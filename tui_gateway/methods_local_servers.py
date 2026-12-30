"""``local_servers.*``: start, stop and watch the model servers on this computer (``agent/local_servers.py``). Bodies are
rebound onto server.py's globals (method_ctx.bind_module) and reference them bare.
"""

from __future__ import annotations

from .method_ctx import HandlerRegistry, bind_module

_registry = HandlerRegistry()
method = _registry.method


def _local_server_answer(rid, call) -> dict:
    from agent.local_servers import LocalServerError
    try:
        return _ok(rid, call())  # ty: ignore[unresolved-reference]  # server binding
    except LocalServerError as exc:
        return _err(rid, 4078, str(exc))  # ty: ignore[unresolved-reference]  # server binding


@method("local_servers.status")
def _(rid, params: dict) -> dict:
    from agent.local_servers import all_status
    return _ok(rid, {"servers": all_status()})  # ty: ignore[unresolved-reference]  # server binding


@method("local_servers.start")
def _(rid, params: dict) -> dict:
    from agent.local_servers import start
    return _local_server_answer(rid, lambda: start(str(params.get("name") or "")))


@method("local_servers.stop")
def _(rid, params: dict) -> dict:
    from agent.local_servers import stop
    return _local_server_answer(rid, lambda: stop(str(params.get("name") or "")))


@method("local_servers.save")
def _(rid, params: dict) -> dict:
    from agent.local_servers import save
    given = [str(params.get(key) or "") for key in ("name", "url", "start", "stop", "model")]
    return _local_server_answer(rid, lambda: {"servers": save(*given)})


def register(server) -> None:
    bind_module(globals(), server, skip=("_",))
    # They ask the server over HTTP and run its commands: never on the socket's read loop.
    server._LONG_HANDLERS = server._LONG_HANDLERS | _registry.names()
