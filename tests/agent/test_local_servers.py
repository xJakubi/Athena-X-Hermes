"""Local model servers: the percentage from vLLM's log or from the last start, and whole starts and stops of real processes."""

from __future__ import annotations

import json
import socket
import subprocess
import sys
import textwrap

import pytest

from agent import local_servers
from tests.waiting import wait_until

# The lines of a real start, in order.
LOG = [
    "(APIServer pid=1) INFO [startup.py:96] non-default args: {'model_tag': 'm'}",
    "(EngineCore pid=2) INFO [core.py:166] Initializing a V1 LLM engine (v0.36) with config: model='m'",
    "(EngineCore pid=2) INFO [model_runner.py:450] Loading model from scratch...",
    "Loading safetensors checkpoint shards:   0% Completed | 0/5 [00:00<?, ?it/s]",
    "Loading safetensors checkpoint shards:  60% Completed | 3/5 [00:19<00:13,  6.79s/it]",
    "Loading safetensors checkpoint shards: 100% Completed | 5/5 [00:22<00:00,  4.54s/it]",
    "(EngineCore pid=2) INFO [model_runner.py:490] Model loading took 15.07 GiB memory and 25.4 seconds",
    "(EngineCore pid=2) INFO [monitor.py:103] [backbone] Initial profiling/warmup run took 48.03 s",
    "(EngineCore pid=2) INFO [gpu_worker.py:959] Available KV cache memory: 8.38 GiB",
    "INFO - flashinfer.jit: [Autotuner]: Autotuning process ends",
    "Capturing CUDA graphs (PIECEWISE):   0%|          | 0/4 [00:00<?, ?it/s]",
    "(EngineCore pid=2) INFO [core.py:438] init engine (profile, create kv cache, warmup model) took 4.93 s",
    "(APIServer pid=1) INFO [entry.py:139] Starting vLLM server on http://0.0.0.0:8000",
]

SERVER = textwrap.dedent("""
    import http.server, pathlib, sys, time
    port, flag, how = int(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
    print("non-default args: {}", flush=True)
    if how == "breaks":
        sys.exit("torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 2 GiB")
    class Models(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200); self.end_headers(); self.wfile.write(b"{}")
        def log_message(self, *a): pass
    while not flag.exists():
        time.sleep(0.05)
    server = http.server.HTTPServer(("127.0.0.1", port), Models)
    server.timeout = 0.05
    while flag.exists():
        server.handle_request()
""")


@pytest.fixture
def machine(tmp_path, monkeypatch):
    """A default home with one server that gets ready when ``flag`` appears and ends when it is taken away."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    script, flag = tmp_path / "server.py", tmp_path / "flag"
    script.write_text(SERVER, encoding="utf-8")
    monkeypatch.setattr(local_servers, "get_default_hermes_root", lambda: tmp_path)
    monkeypatch.setattr(local_servers, "_seen", {})
    monkeypatch.setattr(local_servers, "_ready", set())

    def configure(how: str = "works", **extra) -> None:
        entry = {"url": f"http://127.0.0.1:{port}", "start": [sys.executable, str(script), str(port), str(flag), how],
                 "stop": [sys.executable, "-c", f"import pathlib; pathlib.Path({str(flag)!r}).unlink(missing_ok=True)"], **extra}
        (tmp_path / "config.yaml").write_text(json.dumps({"local_servers": {"muse": entry}}), encoding="utf-8")

    configure()
    yield configure, flag
    flag.touch()  # lets a server that still waits get ready, so that it can end
    local_servers.stop("muse")
    wait_until(lambda: not local_servers._our_process_lives(local_servers.servers()["muse"]), timeout=20)


def state() -> str:
    return local_servers.all_status()[0]["state"]


def test_the_percentage_only_rises_along_a_real_log():
    reached = [local_servers.step_of("\n".join(LOG[:count])) for count in range(len(LOG) + 1)]
    percents = [at for at, _, _ in reached]
    assert percents == sorted(percents) and percents[0] == 0 and percents[-1] == 97
    assert len(set(percents)) >= 11, "steps that do not move the number"
    assert all(at < following < 100 for at, following, _ in reached)


def test_a_server_starts_counts_gets_ready_and_stops(machine):
    _, flag = machine
    assert state() == "stopped"
    first = local_servers.start("muse")
    assert first["state"] == "starting" and first["percent"] < 100
    wait_until(lambda: local_servers.all_status()[0]["percent"] >= 12, timeout=20)
    assert local_servers.start("muse")["state"] == "starting", "a second click started it twice"
    flag.touch()
    wait_until(lambda: state() == "ready", timeout=20)
    assert local_servers.all_status()[0]["percent"] == 100
    # A Hermes that was restarted meanwhile knows it again.
    local_servers._seen.clear()
    assert state() == "ready"
    assert local_servers.stop("muse")["state"] in ("stopping", "stopped")
    wait_until(lambda: state() == "stopped", timeout=20)


def test_a_start_that_breaks_says_why(machine):
    configure, _ = machine
    configure("breaks")
    local_servers.start("muse")
    wait_until(lambda: state() == "failed", timeout=20)
    assert "out of memory" in local_servers.all_status()[0]["error"]
    assert state() == "failed", "the reason was gone after one look"


def test_a_start_in_another_window_is_left_alone(machine):
    configure, _ = machine
    configure(running=[sys.executable, "-c", ""])
    with pytest.raises(local_servers.LocalServerError, match="another window"):
        local_servers.start("muse")
    assert state() == "stopped"


def test_only_what_the_config_names_can_be_started(machine, tmp_path):
    with pytest.raises(local_servers.LocalServerError, match="no local server"):
        local_servers.start("rm -rf")
    (tmp_path / "config.yaml").write_text("local_servers: {half: {url: 'http://127.0.0.1:1'}}", encoding="utf-8")
    assert local_servers.all_status() == []
    machine[0]()


def line(*parts: str) -> str:
    return " ".join(f'"{part}"' for part in parts)


@pytest.fixture
def typed(machine, tmp_path):
    """The same server, started by a line as a user types it and without a command to stop it."""
    configure, flag = machine
    entry = json.loads((tmp_path / "config.yaml").read_text(encoding="utf-8"))["local_servers"]["muse"]
    configure(start=line(*entry["start"]), stop="")
    return configure, flag, entry["start"]


def test_a_typed_line_starts_and_hermes_ends_it_without_a_stop_command(typed):
    _, flag, _ = typed
    local_servers.start("muse")
    flag.touch()
    wait_until(lambda: state() == "ready", timeout=20)
    assert local_servers.stop("muse")["state"] in ("stopping", "stopped")
    wait_until(lambda: state() == "stopped", timeout=20)
    assert flag.exists(), "the server ended by itself, not by the stop"


def test_a_start_can_be_called_off_before_it_answers(typed):
    local_servers.start("muse")
    wait_until(lambda: local_servers.all_status()[0]["percent"] >= 1, timeout=20)
    local_servers.stop("muse")
    assert state() == "stopped"
    assert not local_servers._marked(local_servers.servers()["muse"])


def test_a_command_that_opens_the_server_and_is_done_still_counts_as_loading(typed):
    configure, flag, parts = typed
    opener = f"import subprocess, sys; subprocess.Popen({parts!r}, stdin=-3, stdout=-3, stderr=-3)"
    configure(start=[sys.executable, "-c", opener], stop="")
    local_servers.start("muse")
    wait_until(lambda: local_servers._seen["muse"].process.poll() == 0, timeout=20)
    assert state() == "starting"
    flag.touch()
    wait_until(lambda: state() == "ready", timeout=20)
    local_servers.stop("muse")
    wait_until(lambda: state() == "stopped", timeout=20)
    assert flag.exists()


def test_a_server_started_elsewhere_is_found_by_its_port(typed):
    _, flag, parts = typed
    flag.touch()
    other = subprocess.Popen(parts, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    try:
        wait_until(lambda: state() == "ready", timeout=20)
        local_servers.stop("muse")
        wait_until(lambda: other.poll() is not None, timeout=20)
        assert state() == "stopped"
    finally:
        other.kill()


def test_a_model_that_is_busy_with_an_answer_stays_ready(machine, tmp_path):
    """It takes the connection and says nothing: loading before it ever answered, ready after."""
    with socket.create_server(("127.0.0.1", 0)) as busy:
        url = f"http://127.0.0.1:{busy.getsockname()[1]}/v1"
        (tmp_path / "config.yaml").write_text(json.dumps({"local_servers": {"muse": {"url": url, "start": "x"}}}), encoding="utf-8")
        assert state() == "stopped"
        local_servers._ready.add("muse")
        assert state() == "ready"
    assert state() == "stopped"
    machine[0]()


def test_a_mistyped_program_shows_what_the_shell_says(typed):
    typed[0](start="no-such-program-here --serve", stop="")
    local_servers.start("muse")
    wait_until(lambda: state() == "failed", timeout=20)
    assert "no-such-program-here" in local_servers.all_status()[0]["error"]


def test_the_server_gets_neither_the_keys_nor_the_python_of_hermes(typed, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "secret")
    monkeypatch.setenv("VIRTUAL_ENV", "somewhere")
    env = local_servers._environment(local_servers.servers()["muse"])
    assert "ANTHROPIC_API_KEY" not in env and "VIRTUAL_ENV" not in env
    assert env["HERMES_LOCAL_SERVER"] == "muse" and "PATH" in {key.upper() for key in env}


def test_the_percentage_follows_what_the_last_start_did():
    note = {"took": 100.0, "trace": [[10.0, 1000], [60.0, 5000]]}
    assert local_servers.learned_step(note, 0) == (0.0, 9.7, 10.0)
    assert local_servers.learned_step(note, 990)[0] == pytest.approx(9.7), "a slightly shorter log is the same place"
    assert local_servers.learned_step(note, 5200) == (pytest.approx(58.2), pytest.approx(97.0), 40.0)
    for broken in ({}, {"took": "x", "trace": []}, {"took": 5}):
        at, following, takes = local_servers.learned_step(broken, 10)
        assert at == 0 and following == 97 and takes > 0


def test_a_start_teaches_the_next_one(typed, tmp_path):
    _, flag, _ = typed
    script = tmp_path / "server.py"
    script.write_text(script.read_text(encoding="utf-8").replace("non-default args: {}", "hello"), encoding="utf-8")
    local_servers.start("muse")
    wait_until(lambda: local_servers.all_status()[0]["percent"] >= 1, timeout=20)
    flag.touch()
    wait_until(lambda: state() == "ready", timeout=20)
    note = local_servers._note(local_servers.servers()["muse"])
    assert note["took"] > 0 and note["trace"] and note["steps_known"] is False


def test_saving_changes_only_its_own_section(machine, tmp_path):
    path = tmp_path / "config.yaml"
    path.write_text("# mine\nmodel:\n  default: x  # why\nlocal_servers:\n  muse:\n    url: http://127.0.0.1:1/v1\n"
                    "    start: [wsl.exe, --, /opt/a b.sh]\n    running: [pgrep, x]\n", encoding="utf-8")
    shown = local_servers.all_status()[0]["start"]
    names = [one["name"] for one in local_servers.save("local-127.0.0.1:8283", "http://127.0.0.1:8283/v1", "C:\\AI\\go.cmd")]
    assert names == ["muse", "local-127.0.0.1:8283"]
    local_servers.save("muse", "http://127.0.0.1:1/v1", shown, "pkill x")
    known = local_servers.servers()
    assert known["muse"].start == ["wsl.exe", "--", "/opt/a b.sh"], "an unchanged command lost its parts"
    assert known["muse"].stop == "pkill x" and known["local-127.0.0.1:8283"].start == "C:\\AI\\go.cmd"
    assert "# mine" in path.read_text(encoding="utf-8") and "# why" in path.read_text(encoding="utf-8")
    assert [one["name"] for one in local_servers.save("muse", "http://127.0.0.1:1/v1", "")] == ["local-127.0.0.1:8283"]
    assert local_servers.save("local-127.0.0.1:8283", "http://127.0.0.1:8283/v1", "") == []
    machine[0]()


@pytest.mark.parametrize("given", [("", "http://127.0.0.1:1", "x"), ("a\nb", "http://127.0.0.1:1", "x"), ("a", "file:///x", "x"),
                                   ("a", "http://127.0.0.1:1", "rm -rf /")])
def test_nonsense_and_forbidden_commands_are_not_saved(machine, tmp_path, given):
    before = (tmp_path / "config.yaml").read_text(encoding="utf-8")
    with pytest.raises(local_servers.LocalServerError):
        local_servers.save(*given)
    assert (tmp_path / "config.yaml").read_text(encoding="utf-8") == before


TWO = textwrap.dedent("""
    import http.server, json, sys
    port, model, key = int(sys.argv[1]), sys.argv[2], sys.argv[3]
    class Models(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            allowed = not key or self.headers.get("Authorization") == "Bearer " + key
            self.send_response(200 if allowed else 401); self.end_headers()
            self.wfile.write(json.dumps({"data": [{"id": model}]}).encode() if allowed else b"{}")
        def log_message(self, *a): pass
    http.server.HTTPServer(("127.0.0.1", port), Models).serve_forever()
""")


@pytest.fixture
def shared_port(tmp_path, monkeypatch):
    """Two models that use the same address in turn, as two vLLM scripts on port 8000 do."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    script = tmp_path / "two.py"
    script.write_text(TWO, encoding="utf-8")
    monkeypatch.setattr(local_servers, "get_default_hermes_root", lambda: tmp_path)
    monkeypatch.setattr(local_servers, "_seen", {})
    monkeypatch.setattr(local_servers, "_ready", set())
    url = f"http://127.0.0.1:{port}/v1"

    def configure(key: str = "", told: str = "", providers: dict | None = None) -> None:
        servers = {name: {"url": url, "start": line(sys.executable, str(script), str(port), f"org/{name}", key)} for name in ("Old", "New")}
        known = {name: {"base_url": url, "default_model": f"org/{name}", "api_key": told} for name in servers}
        config = {"local_servers": servers, "providers": known if providers is None else providers}
        (tmp_path / "config.yaml").write_text(json.dumps(config), encoding="utf-8")

    configure()
    yield configure, url
    configure()
    for name in ("Old", "New"):
        local_servers._end(local_servers._marked(local_servers.servers()[name]))


def states() -> dict[str, str]:
    return {one["name"]: one["state"] for one in local_servers.all_status()}


@pytest.mark.parametrize(("key", "told"), [("", ""), ("secret", "secret"), ("secret", "")], ids=["open", "with key", "says nothing"])
def test_two_models_on_one_port_are_told_apart(shared_port, key, told):
    shared_port[0](key, told)
    for running, other in (("Old", "New"), ("New", "Old")):
        local_servers.start(running)
        wait_until(lambda running=running: states()[running] == "ready", timeout=20)
        assert states()[other] == "stopped", "the other model shows as running"
        with pytest.raises(local_servers.LocalServerError, match=f"'{running}' uses the same address"):
            local_servers.start(other)
        local_servers.stop(running)
        wait_until(lambda: set(states().values()) == {"stopped"}, timeout=20)


def test_stopping_a_model_never_ends_the_other_one_on_its_port(shared_port):
    local_servers.start("Old")
    wait_until(lambda: states()["Old"] == "ready", timeout=20)
    local_servers.stop("New")
    assert states()["Old"] == "ready"


def test_a_model_nobody_named_belongs_to_the_server_of_its_port(shared_port, tmp_path):
    """Ollama lists whatever is installed by now, not what it was set up with."""
    shared_port[0](providers={"Old": {"base_url": shared_port[1], "model": "gone"}, "far": {"base_url": "https://x.example/v1", "model": "org/New"}})
    local_servers.start("New")
    wait_until(lambda: local_servers._listeners(local_servers.servers()["New"].port)[0], timeout=20)
    wait_until(lambda: states()["Old"] == "ready", timeout=20)


def test_the_key_goes_to_this_computer_only(tmp_path, monkeypatch):
    monkeypatch.setattr(local_servers, "get_default_hermes_root", lambda: tmp_path)
    provider = {"api_key": "secret", "model": "m"}
    for url, key in (("http://127.0.0.1:1/v1", "secret"), ("http://127.0.0.1:2/v1", ""), ("http://example.com:1/v1", "")):
        config = {"local_servers": {"a": {"url": url, "start": "x"}}, "providers": {"a": {**provider, "base_url": "http://localhost:1/v1"}}}
        (tmp_path / "config.yaml").write_text(json.dumps(config), encoding="utf-8")
        server = local_servers.servers()["a"]
        assert server.key == key and "secret" not in repr(server)


def test_saving_keeps_every_model_a_server_was_set_up_for(shared_port, tmp_path):
    (tmp_path / "config.yaml").write_text("{}", encoding="utf-8")
    url = "http://127.0.0.1:11434/v1"
    local_servers.save("ollama", url, "ollama serve", "", "Qwen3.5:9b")
    local_servers.save("ollama", url, "ollama serve", "", "llama4:latest")
    assert local_servers.save("ollama", url, "ollama serve", "", "qwen3.5:9b")[0]["models"] == ["qwen3.5:9b", "llama4"]
