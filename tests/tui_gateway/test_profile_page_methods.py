"""``profile_card.*`` and ``activity.calendar`` through the real dispatcher, against a real session store."""

from __future__ import annotations

import json
import time
from datetime import datetime, timedelta

import pytest

from agent import activity_calendar
from persistence.conversation.messages import NewMessage
from persistence.conversation.sessions import NewSession, SessionLineageKind
from persistence.core.identity import SessionId
from persistence_assembly import open_persistence, profile_scope
from tests.waiting import wait_until
from tui_gateway import server


class Client:
    def __init__(self) -> None:
        self.frames: list[dict] = []

    def write(self, frame: dict) -> bool:
        self.frames.append(frame)
        return True

    def close(self) -> None:
        pass

    def call(self, method: str, **params) -> dict:
        rid = f"{len(self.frames)}-{method}"
        assert server.dispatch({"id": rid, "method": method, "params": params}, self) is None, "answered on the read loop"
        return wait_until(lambda: next((f for f in self.frames if f.get("id") == rid), None), timeout=30)


@pytest.fixture
def home(tmp_path, monkeypatch):
    launch = tmp_path / "launch"
    launch.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(launch))
    monkeypatch.setattr(server, "_hermes_home", launch)
    server._drop_cfg_cache()
    return launch


@pytest.fixture
def store(home, monkeypatch):
    with open_persistence(profile_scope(home=home), eager=True) as db:
        monkeypatch.setattr(server, "_get_db", lambda: db)
        yield db


def test_the_card_round_trips_and_a_refusal_carries_its_field(home):
    client = Client()
    empty = client.call("profile_card.get")["result"]["card"]
    assert empty == {"name": "", "about": "", "likes": "", "replies": "", "notes": "", "github": "", "resources": []}
    client.call("profile_card.set", card={"name": "Robin", "github": "https://github.com/torvalds"})
    saved = client.call("profile_card.set", card={"likes": "metal, grain"})["result"]["card"]
    assert saved == {**empty, "name": "Robin", "github": "torvalds", "likes": "metal, grain"}
    refused = client.call("profile_card.set", card={"name": "x", "about": "y" * 2001})["error"]
    assert (refused["code"], refused["data"]) == (4074, {"field": "about"})
    assert client.call("profile_card.set", card={"nickname": "J"})["error"]["code"] == 4000
    assert client.call("profile_card.set")["error"]["data"] == {"field": "card"}
    assert client.call("profile_card.get")["result"]["card"] == saved


def test_each_agent_profile_has_its_own_card(home, monkeypatch, tmp_path):
    other = tmp_path / "other"
    other.mkdir()
    monkeypatch.setattr("hermes_cli.profiles.get_profile_dir", lambda name: other)
    client = Client()
    client.call("profile_card.set", card={"name": "Launch"})
    client.call("profile_card.set", profile="other", card={"name": "Other"})
    assert client.call("profile_card.get")["result"]["card"]["name"] == "Launch"
    assert client.call("profile_card.get", profile="other")["result"]["card"]["name"] == "Other"
    assert json.loads((other / "memories" / "profile_card.json").read_text(encoding="utf-8"))["name"] == "Other"


def test_the_calendar_puts_each_sent_message_on_its_local_day(store):
    today = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    midnight = today.timestamp()

    def session(session_id: str, source: str, *times: float, **fields) -> None:
        store.sessions.create(NewSession(SessionId(session_id), source, **fields))
        for at in times:
            store.messages.append(SessionId(session_id), NewMessage("user", f"at {at}", at))
            store.messages.append(SessionId(session_id), NewMessage("assistant", "ok", at))

    session("chat", "desktop", midnight - 1, midnight, midnight + 1)
    session("subagent", "desktop", midnight, parent_session_id=SessionId("chat"), lineage_kind=SessionLineageKind.DELEGATE)
    for source in activity_calendar.AUTOMATED_SOURCES:
        session(source, source, midnight)

    client = Client()
    result = client.call("activity.calendar", days=3)["result"]
    dates = [(today - timedelta(days=ago)).date().isoformat() for ago in (2, 1, 0)]
    assert result == {
        "from": dates[0], "to": dates[2],
        "days": [{"date": day, "github": None, "hermes": sent} for day, sent in zip(dates, (0, 1, 2), strict=True)],
        "github": {"login": "", "total": 0, "error": None, "fetched_at": None}, "hermes": {"total": 3}}
    assert len(client.call("activity.calendar")["result"]["days"]) == activity_calendar.MAX_DAYS
    for days in (0, 372, "many"):
        assert client.call("activity.calendar", days=days)["error"]["data"] == {"field": "days"}


def test_github_being_down_never_fails_the_calendar(store):
    # The suite's network fence is the outage: no lookup of github.com succeeds here.
    client = Client()
    client.call("profile_card.set", card={"github": "torvalds"})
    result = client.call("activity.calendar", days=2)["result"]
    assert [day["github"] for day in result["days"]] == [None, None]
    assert "could not be reached" in result["github"]["error"]
    today = result["to"]
    activity_calendar._cache_path().parent.mkdir(exist_ok=True)
    fetched_at = time.time() - 7200
    activity_calendar._cache_path().write_text(json.dumps({"login": "torvalds", "fetched_at": fetched_at, "days": {today: 4}}))
    result = client.call("activity.calendar", days=2)["result"]
    assert [day["github"] for day in result["days"]] == [None, 4]
    assert (result["github"]["total"], result["github"]["fetched_at"]) == (4, fetched_at)
    assert "could not be reached" in result["github"]["error"]


def test_plan_limits_name_every_cap_of_the_plan(home, monkeypatch):
    from agent import account_usage, account_usage_cache, copilot_quota

    month = copilot_quota.CopilotQuota(67_000, 1_000_000, 6.7, "2099-01-01T00:00:00Z", "credits", True, time.time())
    monkeypatch.setattr(copilot_quota, "copilot_quota", lambda: month)

    limits = [
        {"kind": "weekly_all", "group": "weekly", "percent": 1, "resets_at": "2099-12-27T17:00:00+00:00", "scope": None},
        {"kind": "weekly_scoped", "group": "weekly", "percent": 40, "percent_precise": 40.5, "resets_at": None,
         "scope": {"model": {"id": None, "display_name": "Fable"}, "surface": None}},
        {"kind": "weekly_surface", "group": "weekly", "percent": 90, "scope": {"model": None, "surface": "cowork"}},
        {"kind": "weekly_unread", "group": "weekly", "percent": None, "scope": None},
    ]
    # The older keys beside it say the same week: 1.0 is one percent, never a fraction of the whole.
    payload = {"five_hour": None, "seven_day": {"utilization": 1.0, "resets_at": "2099-12-27T17:00:00+00:00"}, "limits": limits}
    reads: list[str] = []
    monkeypatch.setattr(account_usage, "resolve_anthropic_token", lambda *a, **k: "sk-ant-oat01-test")
    monkeypatch.setattr(account_usage, "_get_anthropic_usage_payload", lambda token: reads.append(token) or payload)
    login = account_usage_cache._token_identity("anthropic", "sk-ant-oat01-test")
    monkeypatch.setattr(account_usage_cache, "_login_id", lambda provider: login)
    for slots in ("_snapshots", "_started", "_last_try", "_rate_limited_until", "_failed"):
        monkeypatch.setattr(account_usage_cache, slots, {})

    client = Client()
    result = client.call("usage.plan_limits")["result"]
    assert [(w["label"], w["used_percent"], w["scope"]) for w in result["windows"]] == [
        ("Current week", 1.0, "account"), ("Fable week", 40.5, "model")]
    assert (result["copilot"]["used_percent"], result["copilot"]["stale"]) == (6.7, False)
    assert result["stale"] is False and result["as_of"] == pytest.approx(time.time(), abs=60)
    assert client.call("usage.plan_limits")["result"] == result and len(reads) == 1, "asked Anthropic again at once"


def test_plan_limits_are_empty_without_a_plan(home, monkeypatch):
    from agent import account_usage, copilot_quota

    monkeypatch.setattr(account_usage, "resolve_anthropic_token", lambda *a, **k: None)
    monkeypatch.setattr(copilot_quota, "copilot_quota", lambda: None)
    assert Client().call("usage.plan_limits")["result"] == {"windows": [], "as_of": None, "stale": False, "copilot": None}


def test_the_usage_report_counts_the_logs_of_this_machine(home, tmp_path, monkeypatch):
    from agent import euro_rate

    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude"))
    monkeypatch.setenv("COPILOT_HOME", str(tmp_path / "copilot"))
    monkeypatch.setattr(euro_rate, "euro_rate", lambda: {"eur_per_usd": 0.9, "date": "2026-12-24"})
    monkeypatch.setattr("agent.models_dev.fetch_models_dev", lambda *a, **k: {})
    log = tmp_path / "claude/projects/shop/a.jsonl"
    log.parent.mkdir(parents=True)
    log.write_text(json.dumps({
        "type": "assistant", "timestamp": datetime.now().astimezone().isoformat(), "requestId": "r", "cwd": "/shop",
        "message": {"id": "m", "model": "claude-opus-5-5", "usage": {"input_tokens": 1_000_000, "output_tokens": 0}}}) + "\n")
    client = Client()
    result = wait_until(lambda: (r := client.call("usage.report", period="week")["result"])["reading"] is None and r, timeout=30)
    assert [(row["model"], row["requests"], row["usd"]) for row in result["rows"]] == [("claude-opus-5-5", 1, 4.0)]
    assert (result["eur_per_usd"], result["eur_date"]) == (0.9, "2026-12-24")
    assert client.call("usage.report", period="century")["error"]
