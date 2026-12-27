"""How much of the GitHub Copilot plan is used this month, asked of the signed-in Copilot CLI.

The CLI keeps its own login and answers ``account.getQuota`` from GitHub, so Hermes never reads a token and no model
is called. The numbers are the account's: other computers and editors count too.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import threading
import time
from contextlib import suppress
from dataclasses import dataclass
from typing import IO, Any, Optional

logger = logging.getLogger(__name__)

REFRESH_AFTER_S = 120.0
STALE_AFTER_S = 15 * 60.0
_TIMEOUT_S = 20.0
_ARGS = ("--headless", "--no-auto-update", "--stdio")


@dataclass(frozen=True)
class CopilotQuota:
    used: float
    included: float
    used_percent: float
    resets_at: Optional[str]
    #: ``credits`` (1 credit is $0.01) or ``requests`` on GitHub's older billing.
    unit: str
    #: Whether work goes on, at a price, once everything included is used.
    goes_on: bool
    as_of: float


_lock = threading.Lock()
_last: Optional[CopilotQuota] = None
_tried: Optional[float] = None


def _command() -> Optional[str]:
    for name in ("HERMES_COPILOT_ACP_COMMAND", "COPILOT_CLI_PATH"):
        if value := os.environ.get(name, "").strip():
            return shutil.which(value)
    return shutil.which("copilot")


def _end(process: subprocess.Popen[bytes]) -> None:
    """The npm command is a shell script around node: ending only the script would leave node running."""
    import psutil
    with suppress(psutil.Error):
        parent = psutil.Process(process.pid)
        for child in (*parent.children(recursive=True), parent):
            with suppress(psutil.Error):
                child.kill()


def _answer(stream: IO[bytes], ident: int) -> dict[str, Any]:
    while True:
        length = 0
        while (header := stream.readline()).strip():
            name, _, value = header.partition(b":")
            if name.strip().lower() == b"content-length":
                length = int(value)
        if not header:
            raise EOFError("the Copilot CLI ended without an answer")
        message = json.loads(stream.read(length)) if length else {}
        if message.get("id") == ident and "method" not in message:
            return message


def _ask(command: str) -> dict[str, Any]:
    process = subprocess.Popen(
        [command, *_ARGS], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    timer = threading.Timer(_TIMEOUT_S, _end, (process,))
    timer.start()
    try:
        assert process.stdin and process.stdout
        body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "account.getQuota", "params": {}}).encode()
        process.stdin.write(b"Content-Length: %d\r\n\r\n%s" % (len(body), body))
        process.stdin.flush()
        return _answer(process.stdout, 1)
    finally:
        timer.cancel()
        _end(process)
        process.wait(timeout=5)


def parse_quota(answer: dict[str, Any], now: float) -> Optional[CopilotQuota]:
    """The monthly allowance; None for a plan without one."""
    plan = ((answer.get("result") or {}).get("quotaSnapshots") or {}).get("premium_interactions") or {}
    included = float(plan.get("entitlementRequests") or 0)
    if plan.get("isUnlimitedEntitlement") or included <= 0:
        return None
    left = plan.get("remainingPercentage")
    over = float(plan.get("overage") or 0)
    used = float(plan.get("usedRequests") or 0) + over
    # GitHub rounds the percentage less than the count it sends beside it.
    percent = 100.0 - float(left) if isinstance(left, (int, float)) and not over else used / included * 100
    return CopilotQuota(
        used=used, included=included, used_percent=round(max(0.0, percent), 2), resets_at=plan.get("resetDate"),
        unit="credits" if plan.get("tokenBasedBilling") else "requests",
        goes_on=bool(plan.get("overageAllowedWithExhaustedQuota")), as_of=now)


def copilot_quota() -> Optional[CopilotQuota]:
    """The last reading, refreshed at most every two minutes. None without a signed-in Copilot CLI."""
    global _last, _tried
    with _lock:
        if _tried is not None and time.monotonic() - _tried < REFRESH_AFTER_S:
            return _last
        _tried = time.monotonic()
        if command := _command():
            try:
                _last = parse_quota(_ask(command), time.time()) or _last
            except (OSError, EOFError, ValueError, subprocess.SubprocessError) as exc:
                logger.info("Copilot's plan could not be read: %s", exc)
        return _last


def is_stale(quota: CopilotQuota) -> bool:
    return time.time() - quota.as_of > STALE_AFTER_S
