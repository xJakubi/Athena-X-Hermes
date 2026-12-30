"""Model servers on this computer that Hermes can start and stop, e.g. vLLM inside WSL.

They are named in the ``local_servers`` section of the default home's ``config.yaml``, because a server belongs to the
machine and not to one agent. The key is the provider's key under ``providers``::

    local_servers:
      my-model:
        url: http://127.0.0.1:8000/v1
        start: [wsl.exe, -d, Ubuntu-24.04, -u, root, --, /opt/my-model/serve.sh]
        stop: [wsl.exe, -d, Ubuntu-24.04, -u, root, --, pkill, -TERM, -f, "[v]llm serve"]
        running: [wsl.exe, -d, Ubuntu-24.04, -u, root, --, pgrep, -f, "[v]llm serve"]

Commands come from that file only, never from a client. A started server outlives Hermes: loading is slow and other
programs may use it. Its state is read from the outside (does it answer, does its process live, what does its log say),
so a restarted Hermes knows it again. The percentage follows the steps in the log: between two steps it creeps towards
the next one without reaching it, and 100 is only ever said by a server that answers.
"""

from __future__ import annotations

import json
import math
import re
import subprocess
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

from hermes_cli._subprocess_compat import pid_exists_stdlib, popen_detached, windows_hide_flags
from hermes_constants import get_default_hermes_root

# What vLLM writes, the percentage that line stands for, and how long the step after it usually takes in seconds.
_STEPS: tuple[tuple[re.Pattern[str], float, float], ...] = tuple((re.compile(p), at, takes) for p, at, takes in (
    (r"non-default args", 12, 8),
    (r"Initializing a V1 LLM engine", 24, 3),
    (r"Loading model from scratch", 28, 2),
    (r"Model loading took", 62, 4),
    (r"Initial profiling/warmup run took", 72, 3),
    (r"Available KV cache memory", 77, 6),
    (r"Autotuning process ends", 86, 3),
    (r"Capturing CUDA graphs", 89, 3),
    (r"init engine .*took", 93, 3),
    (r"Starting vLLM server", 97, 2),
))
_SHARDS = re.compile(r"Loading safetensors checkpoint shards:\s+(\d+)% Completed")
_SHARDS_FROM, _SHARDS_TO, _SHARD_TAKES = 30.0, 60.0, 5.0
_FIRST_STEP_TAKES = 6.0
_ERROR_LINE = re.compile(r"(?:\b\w*(?:Error|Exception)\b: .+|out of memory.*)", re.IGNORECASE)
_STOP_PATIENCE = 40.0


class LocalServerError(Exception):
    """Something the user can act on; the text is shown as it is."""


@dataclass(frozen=True)
class LocalServer:
    name: str
    url: str
    start: list[str]
    stop: list[str]
    running: list[str]


@dataclass
class _Seen:
    """What this process remembers of a start: when the log reached its present step."""

    step: float = 0.0
    since: float = field(default_factory=time.monotonic)
    percent: float = 0.0
    stopping_since: float | None = None


_seen: dict[str, _Seen] = {}
_lock = threading.Lock()


def _command(value: object) -> list[str]:
    return [str(part) for part in value] if isinstance(value, list) else []


def servers() -> dict[str, LocalServer]:
    """The servers in the default home's config; an entry without a url or a start command is left out."""
    import hermes_yaml as yaml
    from hermes_cli.config_backend import read_config_doc_readonly
    try:
        config = read_config_doc_readonly(get_default_hermes_root() / "config.yaml")
    except (OSError, ValueError, yaml.YAMLError):
        return {}
    section = config.get("local_servers") if isinstance(config, dict) else None
    found = {}
    for name, entry in (section.items() if isinstance(section, dict) else ()):
        if isinstance(entry, dict) and entry.get("url") and _command(entry.get("start")):
            found[str(name)] = LocalServer(
                str(name), str(entry["url"]).rstrip("/"), _command(entry["start"]), _command(entry.get("stop")),
                _command(entry.get("running")))
    return found


def _named(name: str) -> LocalServer:
    if (server := servers().get(name)) is None:
        raise LocalServerError(f"There is no local server called '{name}' in config.yaml.")
    return server


def _files(server: LocalServer) -> tuple[Path, Path]:
    folder = get_default_hermes_root() / "logs"
    safe = re.sub(r"[^\w-]", "_", server.name)
    return folder / f"local-server-{safe}.log", folder / f"local-server-{safe}.json"


def _answers(server: LocalServer) -> bool:
    try:
        with urllib.request.urlopen(f"{server.url}/models", timeout=0.6) as reply:
            return reply.status == 200
    except urllib.error.HTTPError as error:
        return error.code in (401, 403)  # it runs, it only wants a key
    except (OSError, ValueError):
        return False


def _our_process_lives(server: LocalServer) -> bool:
    try:
        started = json.loads(_files(server)[1].read_text(encoding="utf-8"))
        pid, at = int(started["pid"]), float(started["at"])
    except (OSError, ValueError, KeyError, TypeError):
        return False
    if not pid_exists_stdlib(pid):
        return False
    try:
        import psutil
        return abs(psutil.Process(pid).create_time() - at) < 30  # the number may belong to a new program by now
    except Exception:
        return True


def _log_text(server: LocalServer) -> str:
    try:
        return _files(server)[0].read_text(encoding="utf-8", errors="replace").replace("\0", "")
    except OSError:
        return ""


def step_of(log: str) -> tuple[float, float, float]:
    """``(percentage reached, percentage of the next step, usual seconds between them)`` for what the log says."""
    at, takes = 0.0, _FIRST_STEP_TAKES
    for pattern, percent, seconds in _STEPS:
        if pattern.search(log):
            at, takes = percent, seconds
    if at < _SHARDS_TO and (shards := _SHARDS.findall(log)):
        at = _SHARDS_FROM + (_SHARDS_TO - _SHARDS_FROM) * max(map(int, shards)) / 100
        takes = _SHARD_TAKES
        if at < _SHARDS_TO:
            return at, min(at + 6, _SHARDS_TO), takes
    return at, next((percent for _, percent, _ in _STEPS if percent > at), 99.0), takes


def _percent(server: LocalServer) -> int:
    at, following, takes = step_of(_log_text(server))
    seen = _seen.setdefault(server.name, _Seen())
    if at > seen.step:
        seen.step, seen.since = at, time.monotonic()
    waited = time.monotonic() - seen.since
    crept = at + (following - at) * 0.9 * (1 - math.exp(-waited / takes))
    seen.percent = max(seen.percent, min(crept, 99.0))
    return int(seen.percent)


def _why_it_ended(server: LocalServer) -> str:
    lines = [found.group(0).strip() for line in _log_text(server).splitlines() if (found := _ERROR_LINE.search(line))]
    return lines[-1][:240] if lines else "The server ended before it was ready."


def status(server: LocalServer) -> dict:
    """``state``: ``stopped``, ``starting``, ``ready``, ``stopping`` or ``failed``."""
    answers, lives = _answers(server), _our_process_lives(server)
    with _lock:
        seen = _seen.get(server.name)
        stopping = seen is not None and seen.stopping_since is not None
        if stopping and (answers or lives) and time.monotonic() - seen.stopping_since < _STOP_PATIENCE:
            state, percent, error = "stopping", 0, ""
        elif answers:
            _seen.pop(server.name, None)
            state, percent, error = "ready", 100, ""
        elif lives:
            state, percent, error = "starting", _percent(server), ""
        else:
            # A start we watched that ended without an answer has failed; everything else is simply not running.
            failed = seen is not None and not stopping
            state, percent, error = ("failed", 0, _why_it_ended(server)) if failed else ("stopped", 0, "")
            if not failed:
                _seen.pop(server.name, None)
    return {"name": server.name, "state": state, "percent": percent, "error": error, "can_stop": bool(server.stop)}


def all_status() -> list[dict]:
    return [status(server) for server in servers().values()]


def _run(command: list[str], timeout: float) -> int:
    return subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          timeout=timeout, creationflags=windows_hide_flags(), check=False).returncode


def start(name: str) -> dict:
    """Starts the server unless it already runs, and answers at once."""
    server = _named(name)
    now = status(server)
    if now["state"] in ("ready", "starting"):
        return now
    if now["state"] == "stopping":
        raise LocalServerError("The server is still stopping. Try again in a moment.")
    log, note = _files(server)
    try:
        if server.running and _run(server.running, 20) == 0:
            raise LocalServerError("The server is already starting in another window.")
        log.parent.mkdir(parents=True, exist_ok=True)
        with log.open("wb") as out:
            # detached-spawn: ok — meant to outlive Hermes: loading is slow, other programs use it, and stop() ends it
            process = popen_detached(server.start, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise LocalServerError(f"The server could not be started: {exc}") from exc
    note.write_text(json.dumps({"pid": process.pid, "at": time.time()}), encoding="utf-8")
    with _lock:
        _seen[server.name] = _Seen()
    return status(server)


def stop(name: str) -> dict:
    """Asks the server to end, however it was started."""
    server = _named(name)
    if not server.stop:
        raise LocalServerError("config.yaml names no command to stop this server.")
    with _lock:
        _seen.setdefault(server.name, _Seen()).stopping_since = time.monotonic()
    try:
        _run(server.stop, 30)
    except (OSError, subprocess.TimeoutExpired) as exc:
        with _lock:
            _seen.pop(server.name, None)
        raise LocalServerError(f"The server could not be stopped: {exc}") from exc
    return status(server)
