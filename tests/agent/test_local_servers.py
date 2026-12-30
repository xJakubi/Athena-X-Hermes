"""Local model servers: the percentage from vLLM's log, and a whole start and stop of a real process."""

from __future__ import annotations

import json
import socket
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
