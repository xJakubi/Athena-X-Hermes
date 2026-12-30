"""Contracts for the model servers on this computer (``methods_local_servers.py``): the start and stop button in the model
list. They belong to the machine, so no call takes a profile. A refusal answers ``4078`` with a message that can be shown
as is.
"""

from __future__ import annotations

from typing import Literal

from .base import Params, Result
from .registry import method


class LocalServer(Result):
    """``name`` is the provider's key in ``providers``. ``percent`` counts while it is ``starting`` and is 100 only when
    the server answers. ``error`` says why a start ``failed``. ``start`` and ``stop`` are the commands as one line; an empty
    ``stop`` means that Hermes ends the server by itself."""

    name: str
    state: Literal["stopped", "starting", "ready", "stopping", "failed"]
    percent: int
    error: str
    can_stop: bool
    url: str
    start: str
    stop: str


class LocalServersResult(Result):
    servers: list[LocalServer]


class LocalServerParams(Params):
    name: str


class LocalServerSaveParams(Params):
    """``url`` is the address of the model. A ``start`` is a line as typed in a terminal; an empty one forgets the server."""

    name: str
    url: str
    start: str
    stop: str = ""


method("local_servers.status", params=Params, result=LocalServersResult,
       doc="Every server named in ``local_servers`` of the default home's config, with its state right now.")
method("local_servers.start", params=LocalServerParams, result=LocalServer,
       doc="Starts one server and answers at once; ``local_servers.status`` tells how far it is.")
method("local_servers.stop", params=LocalServerParams, result=LocalServer,
       doc="Asks one server to end, however it was started.")
method("local_servers.save", params=LocalServerSaveParams, result=LocalServersResult,
       doc="Names, changes or forgets how a server is started, in the default home's config.")
