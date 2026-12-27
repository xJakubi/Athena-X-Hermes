"""``images.*``: the Images page's RPCs, driven through the real dispatcher against a fake Azure server."""

from __future__ import annotations

import json
import threading
from pathlib import Path
from types import SimpleNamespace

import pytest

import hermes_yaml as yaml
from agent.secret_scope import set_multiplex_active
from tests._fixtures.azure_images import B64, KEY, FakeAzure, data_url, error, ok, png, sse
from tests.waiting import wait_until
from tui_gateway import launch_profile_policy, server

PROVIDER = "azure-foundry"


class Client:
    """One connected client: everything the gateway writes to it."""

    def __init__(self):
        self.frames: list[dict] = []

    def write(self, frame: dict) -> bool:
        self.frames.append(frame)
        return True

    def close(self) -> None:
        pass

    def send(self, rid: str, method: str, **params) -> None:
        response = server.dispatch({"id": rid, "method": method, "params": params}, self)
        if response is not None:
            self.frames.append(response)

    def response(self, rid: str) -> dict:
        wait_until(lambda: any(frame.get("id") == rid for frame in self.frames), timeout=30)
        return next(frame for frame in self.frames if frame.get("id") == rid)

    def call(self, method: str, **params) -> dict:
        rid = f"r{len(self.frames)}-{method}"
        self.send(rid, method, **params)
        return self.response(rid)

    def events(self, name: str) -> list[dict]:
        return [f["params"]["payload"] for f in self.frames if f.get("method") == "event" and f["params"]["type"] == name]


@pytest.fixture
def azure():
    fake = FakeAzure()
    yield fake
    fake.httpd.shutdown()


@pytest.fixture
def home(tmp_path, monkeypatch):
    launch = tmp_path / "launch"
    launch.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(launch))
    monkeypatch.setattr(server, "_hermes_home", launch)
    for name in ("AZURE_FOUNDRY_IMAGE_API_KEY", "AZURE_FOUNDRY_API_KEY", "AZURE_FOUNDRY_BASE_URL"):
        monkeypatch.setenv(name, "")
        monkeypatch.delenv(name)
    server._drop_cfg_cache()
    return launch


@pytest.fixture
def client(home):
    return Client()


@pytest.fixture
def ready(client, azure):
    """A client whose profile is set up for the fake server."""
    saved = client.call("images.settings.set", provider=PROVIDER, endpoint=azure.url, deployments=["flare", "other"], api_key=KEY)
    assert "result" in saved, saved
    client.frames.clear()
    return client


def create(client: Client, rid="req-1", **params) -> dict:
    client.send(rid, "images.create", provider=PROVIDER, request_id=rid, **{"prompt": "a fox", **params})
    return client.response(rid)


# ── Capabilities and settings ────────────────────────────────────────────────────────────────────


def test_capabilities_list_the_provider_with_its_limits(client):
    (row,) = [p for p in client.call("images.capabilities")["result"]["providers"] if p["provider"] == PROVIDER]
    assert (row["configured"], row["active"]) == (False, False)
    assert row["options"]["max_images"] == 10 and row["options"]["size_rules"]["multiple_of"] == 16


def test_settings_are_saved_to_config_and_env_and_the_key_is_never_returned(client, home, azure):
    saved = client.call("images.settings.set", provider=PROVIDER, endpoint=azure.url, deployments=["flare", "other"],
                        deployment="other", api_key=f" {KEY} ", activate=True)
    expected = {"provider": PROVIDER, "endpoint": azure.url, "endpoint_source": "image", "deployments": ["flare", "other"],
                "deployment": "other", "api_key_set": True, "api_key_source": "image", "active": True, "everywhere": None}
    assert saved["result"] == {**expected, "not_shared": []}
    assert {**client.call("images.settings.get", provider=PROVIDER)["result"], "not_shared": []} == {**expected, "not_shared": []}
    config = (home / "config.yaml").read_text(encoding="utf-8")
    assert yaml.safe_load(config)["image_gen"] == {
        "provider": PROVIDER, PROVIDER: {"base_url": azure.url, "deployments": ["flare", "other"], "model": "other"}}
    assert KEY in (home / ".env").read_text(encoding="utf-8")
    assert KEY not in config and KEY not in json.dumps(client.frames)


def test_an_empty_key_clears_it_and_an_absent_one_keeps_it(ready):
    assert ready.call("images.settings.set", provider=PROVIDER, deployment="other")["result"]["api_key_set"] is True
    assert ready.call("images.settings.set", provider=PROVIDER, api_key="")["result"]["api_key_set"] is False


@pytest.mark.parametrize("changes", [{"endpoint": "http://example.com"}, {"api_key": {"secret": KEY}}, {"api_key": f"{KEY}\nX=1"}])
def test_a_refused_setting_saves_nothing_and_does_not_echo_the_key(client, home, changes):
    refused = client.call("images.settings.set", provider=PROVIDER, **{"deployments": ["flare"], **changes})
    assert refused["error"]["code"] == 4073
    assert KEY not in json.dumps(client.frames)
    assert not (home / "config.yaml").exists() and not (home / ".env").exists()


def test_settings_of_another_profile_leave_the_launch_profile_alone(client, home, azure, tmp_path, monkeypatch):
    worker = tmp_path / "worker"
    worker.mkdir()
    monkeypatch.setattr(server, "_profile_home", lambda name: worker if name == "worker" else None)
    saved = client.call("images.settings.set", profile="worker", provider=PROVIDER, endpoint=azure.url, api_key=KEY)
    assert saved["result"]["api_key_set"] is True
    assert KEY in (worker / ".env").read_text(encoding="utf-8") and not (home / ".env").exists()
    assert client.call("images.settings.get", provider=PROVIDER)["result"]["api_key_set"] is False


@pytest.fixture
def agents(home, tmp_path, monkeypatch):
    """Two more agents beside the launch profile; the third one's folder is gone."""
    from hermes_cli import profiles
    homes = {name: tmp_path / name for name in ("worker", "painter")}
    for path in homes.values():
        path.mkdir()

    def profile_home(name):
        if name in ("", None, "default"):
            return None
        if name not in homes:
            raise server.ProfileUnavailableError(name)
        return homes[name]

    listed = [SimpleNamespace(name=name) for name in ("default", *homes, "broken")]
    monkeypatch.setattr(server, "_profile_home", profile_home)
    monkeypatch.setattr(profiles, "list_profiles", lambda **_: listed)
    # What the real ``_profile_home`` does before it hands out a second home.
    monkeypatch.setattr(launch_profile_policy, "_snapshot", None)
    launch_profile_policy.activate_multi_profile_hosting()
    yield homes
    set_multiplex_active(False)


def test_everywhere_gives_every_agent_the_connection_and_names_those_it_could_not(client, home, azure, agents):
    (agents["painter"] / "config.yaml").write_text("model:\n  default: kept\n", encoding="utf-8")
    saved = client.call("images.settings.set", profile="worker", provider=PROVIDER, endpoint=azure.url,
                        deployments=["flare", "other"], deployment="other", api_key=KEY, everywhere=True)["result"]
    assert (saved["active"], saved["everywhere"], saved["not_shared"]) == (True, True, ["broken"])
    for path in (home, *agents.values()):
        config = yaml.safe_load((path / "config.yaml").read_text(encoding="utf-8"))
        assert config["image_gen"] == {"provider": PROVIDER, "everywhere": True, PROVIDER: {
            "base_url": azure.url, "deployments": ["flare", "other"], "model": "other"}}
        assert KEY in (path / ".env").read_text(encoding="utf-8")
    assert yaml.safe_load((agents["painter"] / "config.yaml").read_text(encoding="utf-8"))["model"] == {"default": "kept"}
    assert client.call("images.settings.get", profile="painter", provider=PROVIDER)["result"]["everywhere"] is True
    assert KEY not in json.dumps(client.frames)


def test_everywhere_shares_the_saved_key_and_can_be_switched_off_for_new_agents(client, home, azure, agents):
    client.call("images.settings.set", provider=PROVIDER, endpoint=azure.url, deployments=["flare"], api_key=KEY)
    assert not (agents["worker"] / ".env").exists()
    client.call("images.settings.set", provider=PROVIDER, deployment="flare", everywhere=True)
    assert KEY in (agents["worker"] / ".env").read_text(encoding="utf-8")
    assert client.call("images.settings.set", provider=PROVIDER, deployment="flare")["result"]["everywhere"] is True
    off = client.call("images.settings.set", provider=PROVIDER, deployment="flare", activate=True, everywhere=False)["result"]
    assert (off["everywhere"], off["active"]) == (False, True)


def test_everywhere_without_a_key_is_refused(client, home, azure, agents):
    refused = client.call("images.settings.set", provider=PROVIDER, endpoint=azure.url, deployments=["flare"], everywhere=True)
    assert refused["error"]["code"] == 4073
    assert not (agents["worker"] / "config.yaml").exists()


def test_unknown_provider_is_refused(client):
    assert client.call("images.settings.get", provider="fal")["error"]["code"] == 4073


def test_connection_test_reports_without_failing_the_call(ready, azure):
    azure.reply = lambda request: error(401, "Access denied due to invalid subscription key")
    result = ready.call("images.test", provider=PROVIDER)["result"]
    assert (result["ok"], result["error_type"]) == (False, "auth_failed")


# ── Creating, streaming, cancelling ──────────────────────────────────────────────────────────────


def test_create_streams_partials_to_the_caller_and_records_the_image(ready, azure):
    azure.reply = lambda request: (200, {"Content-Type": "text/event-stream"}, sse(
        {"type": "image_generation.partial_image", "partial_image_index": 0, "b64_json": B64},
        {"type": "image_generation.completed", "b64_json": B64, "usage": {"input_tokens": 1, "output_tokens": 2, "total_tokens": 3}}))
    bystander = Client()
    record = create(ready, partial_images=2, quality="low", size="1280x720", model="other")["result"]
    assert ready.events("images.partial") == [{"request_id": "req-1", "index": 0, "image_data": data_url(png())}]
    assert [f.get("id") or f["params"]["type"] for f in ready.frames] == ["images.partial", "req-1"]
    assert bystander.frames == []
    assert (record["prompt"], record["model"], record["modality"]) == ("a fox", "other", "text")
    assert record["settings"] == {"n": 1, "quality": "low", "size": "1280x720"}
    assert record["usage"]["total_tokens"] == 3
    (image,) = record["images"]
    assert Path(image["path"]).read_bytes() == png() and (image["mime"], image["width"], image["height"]) == ("image/png", 64, 64)
    assert ready.call("images.list")["result"] == {"records": [record], "next": None}


def test_create_without_a_size_lets_the_model_choose(ready, azure):
    create(ready)
    assert azure.requests[0]["json"]["size"] == "auto"


def test_edit_with_a_mask(ready, azure):
    record = create(ready, images=[data_url(png()), data_url(png())], mask=data_url(png()), n=2, complexity="high")["result"]
    assert azure.requests[0]["path"].endswith("/images/edits") and [f[0] for f in azure.requests[0]["files"]] == ["image[]", "image[]", "mask"]
    assert (record["modality"], record["input_images"], record["masked"]) == ("image", 2, True)


@pytest.mark.parametrize("params, param", [
    ({"prompt": " "}, "prompt"), ({"n": 11}, "n"), ({"n": "many"}, "n"), ({"size": "1000x1000"}, "size"),
    ({"model": "missing"}, "model"), ({"images": "not-a-list"}, "images")])
def test_invalid_requests_name_the_field_and_never_reach_azure(ready, azure, params, param):
    refused = create(ready, **params)["error"]
    assert (refused["code"], refused["data"]["error_type"], refused["data"]["param"]) == (4073, "invalid_argument", param)
    assert refused["message"] and azure.requests == []


def test_an_azure_failure_carries_its_type_and_retry_time(ready, azure):
    azure.reply = lambda request: error(429, "exceeded the call rate limit", {"Retry-After": "37"})
    failed = create(ready)["error"]
    assert (failed["code"], failed["data"]) == (5073, {"error_type": "rate_limited", "retry_after": 37})
    assert ready.call("images.list")["result"]["records"] == []


def test_cancel_ends_a_running_request_and_frees_its_slot(ready, azure):
    release = threading.Event()

    def reply(request):
        release.wait(20)
        return ok(1)

    azure.reply = reply
    for index in range(3):
        ready.send(f"req-{index}", "images.create", provider=PROVIDER, request_id=f"req-{index}", prompt="a fox")
    wait_until(lambda: len(azure.requests) == 3, timeout=30)
    assert create(ready, rid="req-busy")["error"]["data"]["error_type"] == "busy"
    ready.send("again", "images.create", provider=PROVIDER, request_id="req-0", prompt="a fox")
    assert ready.response("again")["error"]["data"]["param"] == "request_id"
    assert ready.call("images.cancel", request_id="req-0")["result"] == {"cancelled": True}
    assert ready.response("req-0")["error"]["data"] == {"error_type": "cancelled"}
    assert ready.call("images.cancel", request_id="req-0")["result"] == {"cancelled": False}
    release.set()
    assert "result" in ready.response("req-1") and "result" in ready.response("req-2")


# ── History ──────────────────────────────────────────────────────────────────────────────────────


def test_list_pages_newest_first_and_drops_deleted_images(ready):
    records = [create(ready, rid=f"req-{i}", prompt=f"fox {i}")["result"] for i in range(3)]
    first = ready.call("images.list", limit=2)["result"]
    assert [r["prompt"] for r in first["records"]] == ["fox 2", "fox 1"] and first["next"]
    Path(records[0]["images"][0]["path"]).unlink()
    assert ready.call("images.list", limit=2, before=first["next"])["result"] == {"records": [], "next": None}


def test_images_the_agent_generated_are_listed_too(ready):
    from tools.registry import registry

    ready.call("images.settings.set", provider=PROVIDER, activate=True)
    made = json.loads(registry.dispatch("image_generate", {"prompt": "from chat", "quality": "low"}))
    (record,) = ready.call("images.list")["result"]["records"]
    assert (record["prompt"], record["images"][0]["path"], record["settings"]["quality"]) == ("from chat", made["image"], "low")
