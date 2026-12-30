"""Model servers on this computer that Hermes can start and stop: vLLM in WSL, llama.cpp, Ollama, a script of one's own.

They are named in the ``local_servers`` section of the default home's ``config.yaml``, because a server belongs to the
machine and not to one agent. The key is the provider's key under ``providers``::

    local_servers:
      my-model:
        url: http://127.0.0.1:8000/v1
        start: C:\\AI\\start-server.cmd
      other-model:
        url: http://127.0.0.1:8001/v1
        start: [wsl.exe, -d, Ubuntu-24.04, -u, root, --, /opt/other/serve.sh]
        stop: [wsl.exe, -d, Ubuntu-24.04, -u, root, --, pkill, -TERM, -f, "[v]llm serve"]
        running: [wsl.exe, -d, Ubuntu-24.04, -u, root, --, pgrep, -f, "[v]llm serve"]

A command is a line as typed in a terminal, or a list of its parts. ``stop`` may be left out: whatever was started here
carries a mark in its environment, also inside WSL, and is ended by it; a server started elsewhere is found by its port.
Several servers may share a port, one at a time: ``models``, or else the provider's own models, tell whose answer it is.
``save`` writes the section for the app, so a client can name a command there, as it can with ``shell.exec``.

A started server outlives Hermes: loading is slow and other programs may use it. Its state is read from the outside (does
it answer, does its process live, what does its log say), so a restarted Hermes knows it again. The percentage follows the
steps in vLLM's log; for every other server it follows what the log did during the last start. Between two steps it creeps
towards the next one without reaching it, and 100 is only ever said by a server that answers.
"""

from __future__ import annotations

import json
import math
import os
import re
import shlex
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from pathlib import Path

from hermes_cli._subprocess_compat import IS_WINDOWS, pid_exists_stdlib, popen_detached, windows_hide_flags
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

# In the environment of everything started here, so that it is found again whatever it became.
_MARK = "HERMES_LOCAL_SERVER"
# A first start without known steps: a guess in seconds, replaced by what it really took.
_FIRST_GUESS = 45.0
_LEARNED_TO = 97.0
# Programs that listen for others: ending them would take down far more than one model.
_BROKERS = {"wslrelay.exe", "wslhost.exe", "svchost.exe", "system", "com.docker.backend.exe", "docker-proxy", "launchd",
            "systemd"}
# Programs that start their server again when it ends: they have to go with it.
_KEEPERS = {"ollama app.exe"}
_WSL_END = r"""
pids=
for p in /proc/[0-9]*; do
  tr '\0' '\n' < "$p/environ" 2>/dev/null | grep -qxF '@MARK@' && pids="$pids ${p#/proc/}"
done
if [ '@PORT@' != 0 ]; then
  pids="$pids $(ss -ltnpH 'sport = :@PORT@' 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u | tr '\n' ' ')"
fi
[ -n "$(echo $pids)" ] || exit 3
kill -TERM $pids 2>/dev/null
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  kill -0 $pids 2>/dev/null || exit 0
  sleep 0.5
done
kill -KILL $pids 2>/dev/null
exit 0
"""


class LocalServerError(Exception):
    """Something the user can act on; the text is shown as it is."""


@dataclass(frozen=True)
class LocalServer:
    name: str
    url: str
    start: list[str] | str
    stop: list[str] | str
    running: list[str] | str
    # What it serves, and the key it wants, as far as the config says.
    models: tuple[str, ...] = ()
    key: str = field(default="", repr=False)
    # Who else is named with this address, and what those serve.
    others: tuple[tuple[str, tuple[str, ...]], ...] = ()

    @property
    def port(self) -> int:
        parts = urllib.parse.urlsplit(self.url)
        return parts.port or (443 if parts.scheme == "https" else 80)

    @property
    def mark(self) -> str:
        return re.sub(r"[^\w.-]", "_", self.name)


@dataclass
class _Seen:
    """What this process remembers of a start: when the log reached its present step."""

    step: float = 0.0
    since: float = field(default_factory=time.monotonic)
    percent: float = 0.0
    stopping_since: float | None = None
    process: subprocess.Popen | None = None
    started: float = field(default_factory=time.monotonic)
    looked: float = field(default_factory=time.monotonic)
    # ``(seconds since the start, bytes in the log)`` whenever the log had grown.
    trace: list[tuple[float, int]] = field(default_factory=list)
    ours_at: float = 0.0
    ours_live: bool = False


_seen: dict[str, _Seen] = {}
# Who answered when it was last asked.
_ready: set[str] = set()
_lock = threading.Lock()


def _command(value: object) -> list[str] | str:
    return [str(part) for part in value] if isinstance(value, list) else value.strip() if isinstance(value, str) else []


def _as_line(command: list[str] | str) -> str:
    if isinstance(command, str):
        return command
    return subprocess.list2cmdline(command) if IS_WINDOWS else shlex.join(command)


def _runnable(command: list[str] | str) -> list[str] | str:
    """What Popen takes. A line goes through the shell the user typed it for, with its quotes untouched."""
    if isinstance(command, list):
        return command
    if IS_WINDOWS:
        return f'"{os.environ.get("COMSPEC") or "cmd.exe"}" /d /s /c "{command}"'
    return ["/bin/sh", "-c", command]


def _folder(command: list[str] | str) -> str | None:
    """A script finds the files beside it, as after a double click; any other line runs in the user's folder."""
    if isinstance(command, list):
        return None
    first = re.match(r'"([^"]+)"|(\S+)', command)
    program = Path(first.group(1) or first.group(2)) if first else Path()
    return str(program.parent) if program.is_absolute() and program.is_file() else str(Path.home())


def _environment(server: LocalServer) -> dict[str, str]:
    """The user's own environment, without Hermes' keys and Python, and with the mark; WSLENV carries it into WSL."""
    from terminal_backends.local import hermes_subprocess_env
    env = {key: value for key, value in hermes_subprocess_env().items() if key.upper() not in ("VIRTUAL_ENV", "PYTHONHOME")}
    env[_MARK] = server.mark
    if IS_WINDOWS:
        env["WSLENV"] = ":".join(filter(None, (env.get("WSLENV"), _MARK)))
    return env


def servers() -> dict[str, LocalServer]:
    """The servers in the default home's config; an entry without a url or a start command is left out."""
    import hermes_yaml as yaml
    from hermes_cli.config_backend import read_config_doc_readonly
    try:
        config = read_config_doc_readonly(get_default_hermes_root() / "config.yaml")
    except (OSError, ValueError, yaml.YAMLError):
        return {}
    config = config if isinstance(config, dict) else {}
    section, providers = ({str(name): entry for name, entry in part.items() if isinstance(entry, dict)}
                          if isinstance(part := config.get(key), dict) else {} for key in ("local_servers", "providers"))
    serves = {name: (_port(_address(entry)), _models(entry)) for name, entry in providers.items()}
    found = {}
    for name, entry in section.items():
        if entry.get("url") and _command(entry.get("start")):
            provider = providers.get(name, {})
            server = LocalServer(
                name, str(entry["url"]).rstrip("/"), _command(entry["start"]), _command(entry.get("stop")),
                _command(entry.get("running")), tuple(dict.fromkeys((*_models(entry), *_models(provider)))),
                _key(provider) if _port(_address(provider)) == _port(str(entry["url"])) else "")
            found[name] = server
            serves[name] = (server.port, server.models)
    return {name: replace(server, others=tuple((other, models) for other, (port, models) in serves.items()
                                               if port == server.port and other != name))
            for name, server in found.items()}


def _address(entry: dict) -> str:
    return str(entry.get("base_url") or entry.get("api") or entry.get("url") or "")


def _port(url: str) -> int | None:
    """The port of an address on this computer; nothing for any other."""
    try:
        parts = urllib.parse.urlsplit(url)
        here = re.fullmatch(r"localhost|127(\.\d+){3}|0\.0\.0\.0|::1?", parts.hostname or "", re.IGNORECASE)
        return (parts.port or (443 if parts.scheme == "https" else 80)) if here else None
    except ValueError:
        return None


def _plain(model: object) -> str:
    return str(model or "").strip().lower().removesuffix(":latest")


def _models(entry: dict) -> tuple[str, ...]:
    several = entry.get("models")
    named = [entry.get("model"), entry.get("default_model"), *(several if isinstance(several, (dict, list)) else ())]
    return tuple(dict.fromkeys(filter(None, map(_plain, named))))


def _key(provider: dict) -> str:
    from hermes_cli.config import get_env_value
    inline = str(provider.get("api_key") or "").strip()
    name = str(provider.get("key_env") or provider.get("api_key_env") or "").strip()
    if held := re.fullmatch(r"\$\{(\w+)\}", inline):
        inline, name = "", held.group(1)
    try:
        return inline or (get_env_value(name) or "" if name else "")
    except Exception:  # a locked store: the server is asked without a key then, and only says less
        return ""


def _named(name: str) -> LocalServer:
    if (server := servers().get(name)) is None:
        raise LocalServerError(f"There is no local server called '{name}' in config.yaml.")
    return server


def _files(server: LocalServer) -> tuple[Path, Path]:
    return _files_of(server.name)


def _files_of(name: str) -> tuple[Path, Path]:
    folder = get_default_hermes_root() / "logs"
    safe = re.sub(r"[^\w-]", "_", name)
    return folder / f"local-server-{safe}.log", folder / f"local-server-{safe}.json"


def _answers(server: LocalServer) -> bool:
    """Whether the model can be used. One that was ready and takes no new question while it works on one still counts."""
    parts = urllib.parse.urlsplit(server.url)
    try:
        # Windows tries a closed port for half a second and more; an open one here takes a moment only.
        socket.create_connection((parts.hostname or "", server.port), timeout=0.25).close()
    except OSError:
        _ready.discard(server.name)
        return False
    try:
        served = _asked(server)
    except TimeoutError:
        return server.name in _ready
    answer = served is not None and _someone_else(server, served) is None
    (_ready.add if answer else _ready.discard)(server.name)
    return answer


def _someone_else(server: LocalServer, served: frozenset[str]) -> str | None:
    """The other server of this address that ``served`` belongs to. A model nobody named counts as the asked one's."""
    named = {server.name: server.models, **dict(server.others)}
    fitting = [name for name, models in named.items() if not served or served.intersection(models)]
    if len(fitting) > 1:  # it does not say who it is, or two are called the same: then it is the one started last
        at = {name: float(_note_of(name).get("at") or 0) for name in fitting}
        latest = max(fitting, key=lambda name: at[name])
        return latest if server.name not in fitting or at[latest] > at[server.name] else None
    return next((name for name in fitting if name != server.name), None)


def _asked(server: LocalServer) -> frozenset[str] | None:
    """The models that answer, empty when it does not say which; None when nothing usable answers."""
    request = urllib.request.Request(f"{server.url}/models")
    if server.key and _port(server.url):
        request.add_unredirected_header("Authorization", f"Bearer {server.key}")
    try:
        with urllib.request.urlopen(request, timeout=0.6) as reply:
            if reply.status != 200:
                return None
            try:
                listed = json.loads(reply.read(2_000_000))["data"]
                return frozenset(filter(None, (_plain(one.get("id")) for one in listed)))
            except (ValueError, KeyError, TypeError, AttributeError):
                return frozenset()
    except urllib.error.HTTPError as error:
        # It runs: it wants a key, or lists no models; llama.cpp says 503 while it loads.
        return frozenset() if error.code < 500 else None
    except (OSError, ValueError) as error:
        if isinstance(error, TimeoutError) or isinstance(getattr(error, "reason", None), TimeoutError):
            raise TimeoutError from error
        return None


def _note(server: LocalServer) -> dict:
    """What is kept beside the log: the last start, and what it taught about the way to the end."""
    return _note_of(server.name)


def _note_of(name: str) -> dict:
    try:
        note = json.loads(_files_of(name)[1].read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return note if isinstance(note, dict) else {}


def _keep(server: LocalServer, **changes) -> None:
    try:
        _files(server)[1].write_text(json.dumps({**_note(server), **changes}), encoding="utf-8")
    except OSError:
        pass  # only the next percentage is less exact


def _our_process_lives(server: LocalServer) -> bool:
    seen = _seen.get(server.name)
    if seen is not None and seen.process is not None and seen.process.poll() is not None:
        return False
    try:
        started = _note(server)
        pid, at = int(started["pid"]), float(started["at"])
    except (ValueError, KeyError, TypeError):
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


def _log_size(server: LocalServer) -> int:
    try:
        return _files(server)[0].stat().st_size
    except OSError:
        return 0


def learned_step(note: dict, size: int) -> tuple[float, float, float]:
    """Like ``step_of``, from the last start: how far that one was when its log was as long as this one is now."""
    try:
        took = max(float(note["took"]), 0.5)
        trace = [(0.0, 0), *((float(at), int(length)) for at, length in note["trace"])]
    except (KeyError, TypeError, ValueError):
        took, trace = _FIRST_GUESS, [(0.0, 0)]
    # Numbers in the log differ in length from start to start, so a little less counts as the same place.
    here = max(place for place, (_, length) in enumerate(trace) if length * 0.97 <= size)
    at, following = trace[here][0], trace[here + 1][0] if here + 1 < len(trace) else took
    following = max(at, min(following, took))
    return _LEARNED_TO * min(at / took, 1), _LEARNED_TO * following / took, max(following - at, 0.3)


def _percent(server: LocalServer) -> int:
    seen = _seen.setdefault(server.name, _Seen())
    size = _log_size(server)
    if not seen.trace or size > seen.trace[-1][1]:
        seen.trace.append((time.monotonic() - seen.started, size))
    at, following, takes = step_of(_log_text(server))
    learned = at == 0 and not _note(server).get("steps_known")
    if learned:
        at, following, takes = learned_step(_note(server), size)
    if at > seen.step:
        seen.step, seen.since = at, time.monotonic()
    waited = (time.monotonic() - seen.since) / takes
    if learned:  # steady up to nine tenths of the way, then ever slower: this start may take longer than the last
        crept = 0.9 * waited if waited < 1 else 0.9 + 0.1 * (1 - math.exp(1 - waited))
    else:
        crept = 0.9 * (1 - math.exp(-waited))
    seen.percent = max(seen.percent, min(at + (following - at) * crept, 99.0))
    return int(seen.percent)


def _learn(server: LocalServer, seen: _Seen) -> None:
    """Keeps how the start went. Nobody looked just before the end: then its time is not known, and the old one stays."""
    if time.monotonic() - seen.looked > 4 or not seen.trace:
        return
    if step_of(_log_text(server))[0]:
        _keep(server, steps_known=True)
        return
    steps = seen.trace[:: max(1, len(seen.trace) // 40)]
    _keep(server, steps_known=False, took=round(time.monotonic() - seen.started, 1),
          trace=[(round(at, 1), size) for at, size in steps if size])


def _why_it_ended(server: LocalServer) -> str:
    lines = [found.group(0).strip() for line in _log_text(server).splitlines() if (found := _ERROR_LINE.search(line))]
    if not lines:  # e.g. the shell's two lines about a program it does not know
        lines = [" ".join(line.strip() for line in _log_text(server).splitlines() if line.strip())[-240:]]
    return lines[-1][:240] or "The server ended before it was ready."


def _marked(server: LocalServer) -> list:
    import psutil
    found = []
    for process in psutil.process_iter():
        try:
            if process.pid != os.getpid() and process.environ().get(_MARK) == server.mark:
                found.append(process)
        except (psutil.Error, OSError):
            continue
    return found


def _handed_over(server: LocalServer, seen: _Seen) -> bool:
    """The command is done, without an error, and the server it opened (a new window, a service) still loads."""
    if seen.process is None or seen.process.poll() != 0:
        return False
    now = time.monotonic()
    if now - seen.started < 20:
        return True
    if "wsl" in _as_line(server.start).lower():  # its processes are not in this system's list
        return now - seen.started < 300
    if now - seen.ours_at > 5:
        seen.ours_at, seen.ours_live = now, bool(_marked(server))
    return seen.ours_live


def status(server: LocalServer) -> dict:
    """``state``: ``stopped``, ``starting``, ``ready``, ``stopping`` or ``failed``."""
    answers, lives = _answers(server), _our_process_lives(server)
    with _lock:
        seen = _seen.get(server.name)
        stopping = seen is not None and seen.stopping_since is not None
        if stopping and (answers or lives) and time.monotonic() - seen.stopping_since < _STOP_PATIENCE:
            state, percent, error = "stopping", 0, ""
        elif answers:
            if seen is not None and not stopping:
                _learn(server, seen)
            _seen.pop(server.name, None)
            state, percent, error = "ready", 100, ""
        elif lives or (seen is not None and not stopping and _handed_over(server, seen)):
            state, percent, error = "starting", _percent(server), ""
        else:
            # A start we watched that ended without an answer has failed; everything else is simply not running.
            failed = seen is not None and not stopping
            state, percent, error = ("failed", 0, _why_it_ended(server)) if failed else ("stopped", 0, "")
            if not failed:
                _seen.pop(server.name, None)
        if seen is not None:
            seen.looked = time.monotonic()
    return {"name": server.name, "state": state, "percent": percent, "error": error, "can_stop": True,
            "url": server.url, "start": _as_line(server.start), "stop": _as_line(server.stop), "models": list(server.models)}


def _in_the_way(server: LocalServer) -> str | None:
    """Another server that runs or loads at the same address: two cannot have it."""
    known = servers()
    for name, _ in server.others:
        if name in known and status(known[name])["state"] in ("starting", "ready", "stopping"):
            return name
    try:
        served = _asked(server)
    except TimeoutError:
        return None
    return _someone_else(server, served) if served else None


def all_status() -> list[dict]:
    known = list(servers().values())
    if len(known) < 2:
        return [status(server) for server in known]
    with ThreadPoolExecutor(min(len(known), 8)) as together:  # each may take most of a second to say nothing
        return list(together.map(status, known))


def _run(command: list[str] | str, timeout: float) -> int:
    return subprocess.run(_runnable(command), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          timeout=timeout, creationflags=windows_hide_flags(), check=False).returncode


def start(name: str) -> dict:
    """Starts the server unless it already runs, and answers at once."""
    server = _named(name)
    now = status(server)
    if now["state"] in ("ready", "starting"):
        return now
    if now["state"] == "stopping":
        raise LocalServerError("The server is still stopping. Try again in a moment.")
    if server.others and (other := _in_the_way(server)):
        raise LocalServerError(f"'{other}' uses the same address, port {server.port}. Stop it first, then start this one.")
    log = _files(server)[0]
    try:
        if server.running and _run(server.running, 20) == 0:
            raise LocalServerError("The server is already starting in another window.")
        log.parent.mkdir(parents=True, exist_ok=True)
        with log.open("wb") as out:
            # detached-spawn: ok — meant to outlive Hermes: loading is slow, other programs use it, and stop() ends it
            process = popen_detached(_runnable(server.start), stdin=subprocess.DEVNULL, stdout=out,
                                     stderr=subprocess.STDOUT, env=_environment(server), cwd=_folder(server.start))
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise LocalServerError(f"The server could not be started: {exc}") from exc
    _keep(server, pid=process.pid, at=time.time())
    with _lock:
        _seen[server.name] = _Seen(process=process)
    return status(server)


def _listeners(port: int) -> tuple[list, bool]:
    """Who listens on the port here, and whether that is only a program that passes it on, e.g. into WSL."""
    import psutil
    found, broker = {}, False
    try:
        connections = psutil.net_connections("tcp")
    except (psutil.Error, OSError):
        return [], False
    for connection in connections:
        # Windows may call a listening socket NONE; having no far end is what tells it.
        listens = connection.status in (psutil.CONN_LISTEN, psutil.CONN_NONE) and not connection.raddr
        if not listens or not connection.laddr or connection.laddr.port != port:
            continue
        try:
            process = psutil.Process(connection.pid) if connection.pid else None
            if process is None or process.pid <= 4 or process.name().lower() in _BROKERS:
                broker = True
            elif process.pid != os.getpid():
                found[process.pid] = process
        except (psutil.Error, OSError):
            broker = True
    return list(found.values()), broker


def _keepers(processes: list) -> list:
    import psutil
    found = []
    for process in processes:
        try:
            found += [one for one in process.parents() if one.name().lower() in _KEEPERS]
        except (psutil.Error, OSError):
            continue
    return found


def _end(processes: list) -> None:
    import psutil
    everyone = {}
    for process in processes:
        try:
            everyone.update({one.pid: one for one in (*process.children(recursive=True), process)})
        except (psutil.Error, OSError):
            continue
    everyone.pop(os.getpid(), None)
    for how in ("terminate", "kill"):
        for process in everyone.values():
            try:
                getattr(process, how)()
            except (psutil.Error, OSError):
                continue
        _, left = psutil.wait_procs(list(everyone.values()), timeout=10)
        if not left:
            return


def _end_in_wsl(server: LocalServer, port: int) -> None:
    """Ends what carries the mark in every WSL system that runs, and with a ``port`` whoever listens there."""
    if not IS_WINDOWS:
        return
    env = {**os.environ, "WSL_UTF8": "1"}
    try:
        listed = subprocess.run(["wsl.exe", "--list", "--running", "--quiet"], stdin=subprocess.DEVNULL, capture_output=True,
                                timeout=15, env=env, creationflags=windows_hide_flags(), check=False)
    except FileNotFoundError:  # a computer without WSL
        return
    script = _WSL_END.replace("@MARK@", f"{_MARK}={server.mark}").replace("@PORT@", str(port))
    for system in listed.stdout.decode("utf-8", "replace").replace("\0", "").split("\n"):
        if (system := system.strip()) and not system.startswith("docker-desktop"):
            subprocess.run(["wsl.exe", "-d", system, "-u", "root", "--", "sh", "-s"], input=script.encode(), capture_output=True,
                           timeout=30, creationflags=windows_hide_flags(), check=False)


def _end_without_a_command(server: LocalServer) -> None:
    import psutil
    by_wsl = "wsl" in _as_line(server.start).lower()
    if by_wsl:
        _end_in_wsl(server, 0)
    ours = _marked(server)
    if _our_process_lives(server):
        ours.append(psutil.Process(int(_note(server)["pid"])))
    _end(ours)
    if not _answers(server):
        return
    # Started in a window of its own, or before Hermes knew it: the port says who it is.
    listeners, broker = _listeners(server.port)
    _end([*_keepers(listeners), *listeners])
    if IS_WINDOWS and (broker or not listeners):
        _end_in_wsl(server, server.port)
    for _ in range(20):
        if not _answers(server):
            return
        time.sleep(0.25)
    raise LocalServerError("Hermes cannot end this server by itself. Close its window, or enter a stop command for it.")


def stop(name: str) -> dict:
    """Asks the server to end, however it was started."""
    server = _named(name)
    with _lock:
        _seen.setdefault(server.name, _Seen()).stopping_since = time.monotonic()
    try:
        if server.stop:
            _run(server.stop, 30)
        else:
            _end_without_a_command(server)
    except (OSError, subprocess.TimeoutExpired, LocalServerError) as exc:
        with _lock:
            _seen.pop(server.name, None)
        if isinstance(exc, LocalServerError):
            raise
        raise LocalServerError(f"The server could not be stopped: {exc}") from exc
    return status(server)


def save(name: str, url: str, start: str, stop: str = "", model: str = "") -> list[dict]:
    """Names, changes or (without a start command) forgets a server, and answers with all of them."""
    from hermes_cli.config import is_managed
    from hermes_cli.config_backend import ConfigWriteError, read_config_doc, write_config_key
    from approval.detection.patterns import detect_hardline_command
    name, url, start, stop, model = (value.strip() for value in (name, url, start, stop, model))
    if not name or len(name) > 120 or any(ord(sign) < 32 for sign in name + url + start + stop + model):
        raise LocalServerError("The name and the commands have to be one line each.")
    if urllib.parse.urlsplit(url).scheme not in ("http", "https"):
        raise LocalServerError("The address of the model has to start with http:// or https://.")
    for line in (start, stop):
        blocked, why = detect_hardline_command(line) if line else (False, "")
        if blocked:
            raise LocalServerError(f"Hermes never runs this command: {why}.")
    if is_managed():
        raise LocalServerError("The settings of this Hermes are managed elsewhere and cannot be changed here.")
    path = get_default_hermes_root() / "config.yaml"
    try:
        document = read_config_doc(path) if path.exists() else {}
        section = document.get("local_servers") if isinstance(document, dict) else None
        section = {str(key): value for key, value in section.items()} if isinstance(section, dict) else {}
        if start:
            entry = dict(section[name]) if isinstance(section.get(name), dict) else {}
            entry["url"] = url
            if model and _plain(model) not in _models(entry):
                entry["models"] = [*(entry["models"] if isinstance(entry.get("models"), list) else ()), model]
            for key, line in (("start", start), ("stop", stop)):
                if _as_line(_command(entry.get(key))) != line:  # an unchanged list keeps its exact parts
                    entry[key] = line
                    entry.pop("running", None)
            section[name] = {key: value for key, value in entry.items() if value}
        else:
            section.pop(name, None)
        write_config_key(path, "local_servers", section or None)
    except (OSError, ValueError, ConfigWriteError) as exc:
        raise LocalServerError(f"The settings could not be saved: {exc}") from exc
    return all_status()
