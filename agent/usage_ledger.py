"""Every model request made on this machine, for the Usage page: Claude Code's and the Copilot CLI's from their logs,
Hermes's from its session store.

The ledger is ``<HERMES_HOME>/usage_ledger.db``. Logs are only read, and only from where the last scan stopped, so the
first scan takes about half a minute for gigabytes of them and later ones take none. The ledger outlives the logs:
Claude Code deletes its own after a while.

One request is one row. Claude Code writes a line per content block and copies lines into resumed chats, so a request
is known by the ids Anthropic gave it, never by its line. Copilot states what each request cost; Claude Code does not,
so its rows are priced when they are read and follow the price table.
"""

from __future__ import annotations

import json
import logging
import os
import re
import sqlite3
import threading
import time
from collections.abc import Iterator
from contextlib import closing
from contextvars import copy_context
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Optional

from hermes_constants import get_hermes_home

logger = logging.getLogger(__name__)

Period = Literal["day", "week", "month", "year"]
PERIOD_DAYS: dict[str, int] = {"week": 7, "month": 30, "year": 365}

#: GitHub's price of one AI credit, and the unit Copilot counts in.
USD_PER_CREDIT = 0.01
NANO_PER_CREDIT = 1e9

#: Asked again within this long, the ledger answers from what it has.
RESCAN_AFTER_S = 15.0

_SAVE_EVERY = 64 * 1024 * 1024

_SCHEMA = """
CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, model TEXT NOT NULL, project TEXT NOT NULL, at REAL NOT NULL,
  calls INTEGER NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL, cache_read INTEGER NOT NULL,
  cache_write INTEGER NOT NULL, cache_write_1h INTEGER NOT NULL, fast INTEGER NOT NULL, paid TEXT NOT NULL, usd REAL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS requests_at ON requests (at);
CREATE TABLE IF NOT EXISTS files (
  path TEXT PRIMARY KEY, read_to INTEGER NOT NULL, project TEXT NOT NULL
) WITHOUT ROWID;
"""
# A request's later lines know more of its output than the first; nothing else about it changes.
_INSERT = """
INSERT INTO requests VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (id) DO UPDATE SET output = max(output, excluded.output), at = min(at, excluded.at)
"""

_CONTEXT_TAG = re.compile(r"\[[^\]]*\]$")
_DATE_TAG = re.compile(r"-\d{8}$")
_LOCAL_HOST = re.compile(r"^https?://(localhost|127\.|0\.0\.0\.0|\[::1\])", re.IGNORECASE)


@dataclass(frozen=True)
class Request:
    id: str
    source: Literal["claude-code", "copilot", "hermes"]
    model: str
    project: str
    at: float
    input: int = 0
    output: int = 0
    cache_read: int = 0
    cache_write: int = 0
    cache_write_1h: int = 0
    calls: int = 1
    fast: bool = False
    #: ``plan``: a subscription covers it. ``key``: billed to an API key. ``local``: a model on this machine.
    paid: Literal["plan", "key", "local"] = "plan"
    usd: Optional[float] = None

    def row(self) -> tuple[Any, ...]:
        return (self.id, self.source, self.model, self.project, self.at, self.calls, self.input, self.output,
                self.cache_read, self.cache_write, self.cache_write_1h, int(self.fast), self.paid, self.usd)


def model_key(name: str) -> str:
    """One name per model: Copilot writes ``claude-sonnet-5.5`` for what Anthropic calls ``claude-sonnet-5-5``."""
    name = _DATE_TAG.sub("", _CONTEXT_TAG.sub("", name.strip().lower().rpartition("/")[2]))
    return name.replace(".", "-") if name.startswith("claude") else name


def _project(folder: Any) -> str:
    return re.split(r"[\\/]", str(folder or "").rstrip("\\/"))[-1]


@lru_cache(maxsize=4096)
def _started_in(folder: str, slug: str) -> str:
    """The project a Claude Code chat belongs to. Its logs lie in a folder named after where it was started, every
    odd character a dash; the folder on a line is wherever its last command went."""
    at = folder.rstrip("\\/")
    while at:
        if re.sub(r"[^A-Za-z0-9]", "-", at).lower() == slug.lower():
            return _project(at)
        at = re.sub(r"[\\/]*[^\\/]*$", "", at)
    return _project(folder)


def _epoch(stamp: Any) -> Optional[float]:
    try:
        return datetime.fromisoformat(str(stamp)).timestamp()
    except ValueError:
        return None


def _count(value: Any) -> int:
    return int(value) if isinstance(value, (int, float)) and value > 0 else 0


# ── The two logs ──────────────────────────────────────────────────────────────────────────────


def claude_request(line: bytes, slug: str) -> Optional[Request]:
    """The request a line of a Claude Code log reports on, if it reports on one."""
    # Nearly every byte of these logs is something else, so most lines are never parsed.
    if b'"usage"' not in line or b'"assistant"' not in line or line.startswith(b'{"type":"api-request'):
        return None
    entry = _json(line)
    message = entry.get("message")
    if entry.get("type") != "assistant" or not isinstance(message, dict):
        return None
    usage, model, at = message.get("usage"), str(message.get("model") or ""), _epoch(entry.get("timestamp"))
    if not isinstance(usage, dict) or not model or model.startswith("<") or at is None or not message.get("id"):
        return None
    tiers = usage.get("cache_creation")
    return Request(
        id=f"claude:{message['id']}:{entry.get('requestId') or ''}", source="claude-code", model=model_key(model),
        project=_started_in(str(entry.get("cwd") or ""), slug), at=at, input=_count(usage.get("input_tokens")),
        output=_count(usage.get("output_tokens")), cache_read=_count(usage.get("cache_read_input_tokens")),
        cache_write=_count(usage.get("cache_creation_input_tokens")),
        cache_write_1h=_count(tiers.get("ephemeral_1h_input_tokens")) if isinstance(tiers, dict) else 0,
        fast=usage.get("speed") == "fast")


def copilot_request(line: bytes, project: str) -> Optional[Request]:
    """The request a line of a Copilot session's events reports on, at the price GitHub put on it."""
    if b'"session.usage_record"' not in line:
        return None
    entry = _json(line)
    usage, at = (entry.get("data") or {}).get("usage"), _epoch(entry.get("timestamp"))
    if entry.get("type") != "session.usage_record" or not isinstance(usage, dict) or at is None:
        return None
    ident = (usage.get("accounting") or {}).get("usageId") or usage.get("apiCallId")
    if not ident or not usage.get("model"):
        return None
    read, write = _count(usage.get("cacheReadTokens")), _count(usage.get("cacheWriteTokens"))
    nano = (usage.get("copilotUsage") or {}).get("totalNanoAiu")
    own_key = usage.get("isByok") is True
    return Request(
        id=f"copilot:{ident}", source="copilot", model=model_key(str(usage["model"])), project=project, at=at,
        # Copilot's input counts the cached part too.
        input=max(0, _count(usage.get("inputTokens")) - read - write), output=_count(usage.get("outputTokens")),
        cache_read=read, cache_write=write, paid="key" if own_key else "plan",
        usd=float(nano) / NANO_PER_CREDIT * USD_PER_CREDIT if isinstance(nano, (int, float)) and not own_key else None)


def _json(line: bytes) -> dict[str, Any]:
    try:
        entry = json.loads(line)
    except ValueError:  # cut off mid-write, or not ours to understand
        return {}
    return entry if isinstance(entry, dict) else {}


def log_files() -> list[tuple[Literal["claude-code", "copilot"], Path]]:
    claude = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / "projects"
    copilot = Path(os.environ.get("COPILOT_HOME") or Path.home() / ".copilot") / "session-state"
    return [*(("claude-code", path) for path in claude.rglob("*.jsonl")),
            *(("copilot", path) for path in copilot.glob("*/events.jsonl"))]


# ── Scanning ──────────────────────────────────────────────────────────────────────────────────


class Scan:
    """One home's scan. ``progress`` is None when nothing is being read."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.thread: Optional[threading.Thread] = None
        self.total = self.done = 0
        self.finished: Optional[float] = None

    @property
    def progress(self) -> Optional[float]:
        if self.thread is None or not self.thread.is_alive():
            return None
        return min(1.0, self.done / self.total) if self.total else 0.0


_scans: dict[Path, Scan] = {}
_scans_lock = threading.Lock()


def ledger_path(home: Optional[Path] = None) -> Path:
    return Path(home or get_hermes_home()) / "usage_ledger.db"


def _open(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(path, timeout=30)
    db.execute("PRAGMA journal_mode = WAL")
    db.executescript(_SCHEMA)
    return db


def _lines(path: Path, start: int, scan: Scan) -> Iterator[tuple[bytes, int]]:
    """Whole lines from *start* on, each with where it ends. A last line still being written waits for the next scan."""
    with path.open("rb") as log:
        log.seek(start)
        at = start
        for line in log:
            at += len(line)
            scan.done += len(line)
            if line.endswith(b"\n"):
                yield line, at


def _read_log(db: sqlite3.Connection, source: str, path: Path, scan: Scan) -> None:
    known = db.execute("SELECT read_to, project FROM files WHERE path = ?", (str(path),)).fetchone()
    start, project = known or (0, "")
    slug = next((path.parts[i + 1] for i, part in enumerate(path.parts[:-1]) if part == "projects"), "")
    size = path.stat().st_size
    if size == start:
        return
    if size < start:  # replaced by a shorter one; what was counted stays counted
        start = 0
    rows, end, saved = [], start, start

    def save() -> None:
        with db:
            db.executemany(_INSERT, rows)
            db.execute("INSERT OR REPLACE INTO files VALUES (?, ?, ?)", (str(path), end, project))
        rows.clear()

    for line, end in _lines(path, start, scan):
        if source == "copilot":
            if not project and b'"session.start"' in line:
                context = (_json(line).get("data") or {}).get("context") or {}
                project = _project(context.get("gitRoot") or context.get("cwd"))
            request = copilot_request(line, project)
        else:
            request = claude_request(line, slug)
        if request:
            rows.append(request.row())
        if end - saved > _SAVE_EVERY:  # one log can be gigabytes, and the page shows what is saved
            save()
            saved = end
    save()


def _read_hermes(db: sqlite3.Connection, store: Path) -> None:
    """Hermes keeps totals per chat and model, so each scan books what was added since the last one, at the time it
    was last added to. Copilot's own log already has what Hermes asked through its CLI."""
    if not store.exists():
        return
    with closing(sqlite3.connect(f"{store.resolve().as_uri()}?mode=ro", uri=True, timeout=10)) as chats:
        totals = chats.execute(
            "SELECT u.session_id, u.model, u.billing_provider, u.billing_base_url, u.billing_mode, u.task, "
            "u.api_call_count, u.input_tokens, u.output_tokens, u.cache_read_tokens, u.cache_write_tokens, "
            "CASE WHEN u.actual_cost_usd > 0 THEN u.actual_cost_usd ELSE u.estimated_cost_usd END, u.last_seen, "
            "COALESCE(s.git_repo_root, s.cwd) FROM session_model_usage u JOIN sessions s ON s.id = u.session_id "
            "WHERE u.api_call_count > 0 AND u.last_seen IS NOT NULL").fetchall()
    with db:
        for chat, model, provider, url, mode, task, calls, tokens_in, out, read, write, usd, at, folder in totals:
            if provider.startswith("copilot"):
                continue
            key = f"hermes:{chat}:{model}:{provider}:{url}:{mode}:{task}:"
            booked = db.execute(
                "SELECT COALESCE(sum(calls), 0), COALESCE(sum(input), 0), COALESCE(sum(output), 0), "
                "COALESCE(sum(cache_read), 0), COALESCE(sum(cache_write), 0), COALESCE(sum(usd), 0) FROM requests "
                "WHERE id >= ? AND id < ?", (key, key[:-1] + ";")).fetchone()
            if calls <= booked[0]:
                continue
            local = bool(_LOCAL_HOST.match(url or ""))
            db.execute(_INSERT, Request(
                id=f"{key}{calls}", source="hermes", model=model_key(model), project=_project(folder), at=at,
                calls=calls - booked[0], input=max(0, tokens_in - booked[1]), output=max(0, out - booked[2]),
                cache_read=max(0, read - booked[3]), cache_write=max(0, write - booked[4]),
                paid="local" if local else "plan" if _on_a_plan(provider, model, mode) else "key",
                # Nothing booked means nobody priced it, not that it was free.
                usd=0.0 if local else max(0.0, usd - booked[5]) if usd else None).row())


def _on_a_plan(provider: str, model: str, mode: str) -> bool:
    if "subscription" in (mode or ""):
        return True
    # Small helper calls carry no provider; they use the chat's own login.
    if provider != "anthropic" and not (not provider and model.startswith("claude")):
        return False
    from agent.anthropic_credentials import _is_oauth_token, resolve_anthropic_token
    token = resolve_anthropic_token()
    return bool(token and _is_oauth_token(token))


def scan_now(home: Path, scan: Scan) -> None:
    logs = log_files()
    with closing(_open(ledger_path(home))) as db:
        read_to = dict(db.execute("SELECT path, read_to FROM files"))
        waiting = []
        for source, path in logs:
            try:
                size = path.stat().st_size
            except OSError:
                continue
            start = read_to.get(str(path), 0)
            if size != start:
                waiting.append((path.stat().st_mtime, source, path))
                scan.total += size - start if size > start else size
        # Newest first: the page shows this week while it still reads last month.
        for _, source, path in sorted(waiting, key=lambda item: item[0], reverse=True):
            try:
                _read_log(db, source, path, scan)
            except OSError as exc:
                logger.warning("usage ledger: %s could not be read: %s", path, exc)
        try:
            _read_hermes(db, Path(home) / "state.db")
        except sqlite3.Error as exc:
            logger.warning("usage ledger: Hermes's own chats could not be read: %s", exc)


def start_scan(home: Optional[Path] = None) -> Scan:
    """Read what is new in the background, unless that is happening or just happened."""
    home = Path(home or get_hermes_home())
    with _scans_lock:
        scan = _scans.setdefault(home, Scan())
    with scan.lock:
        running = scan.thread is not None and scan.thread.is_alive()
        if running or (scan.finished is not None and time.monotonic() - scan.finished < RESCAN_AFTER_S):
            return scan
        scan.total = scan.done = 0

        def run() -> None:
            try:
                scan_now(home, scan)
            except Exception:
                logger.exception("usage ledger: the scan failed")
            finally:
                scan.finished = time.monotonic()

        def prices() -> None:
            from agent.models_dev import fetch_models_dev
            fetch_models_dev()

        # Whose login a chat used is that profile's secret, so the thread has to know which profile it reads for.
        threading.Thread(target=copy_context().run, args=(prices,), name="usage-prices", daemon=True).start()
        scan.thread = threading.Thread(target=copy_context().run, args=(run,), name="usage-ledger", daemon=True)
        scan.thread.start()
    return scan


# ── Reading ───────────────────────────────────────────────────────────────────────────────────


def _price(model: str, fast: bool, tokens: tuple[int, int, int, int, int]) -> Optional[float]:
    """What Anthropic's API would have charged; None without a price for the model."""
    from agent.usage_pricing import _anthropic_fast_mode_entry, get_pricing_entry
    entry = _anthropic_fast_mode_entry(model) if fast else get_pricing_entry(model, provider="anthropic")
    if entry is None or entry.input_cost_per_million is None or entry.output_cost_per_million is None:
        return None
    fresh, out, read, write, hour = tokens
    rate_in = entry.input_cost_per_million
    rate_read = rate_in if entry.cache_read_cost_per_million is None else entry.cache_read_cost_per_million
    rate_write = rate_in if entry.cache_write_cost_per_million is None else entry.cache_write_cost_per_million
    # Keeping a cache for an hour costs twice the input price; the table's write rate is the five-minute one.
    hour = min(hour, write)
    total = (fresh * rate_in + out * entry.output_cost_per_million + read * rate_read + (write - hour) * rate_write
             + hour * (entry.cache_write_1h_cost_per_million or rate_in * 2))
    return float(total / Decimal(1_000_000))


def period_start(period: str, now: Optional[datetime] = None) -> datetime:
    """The last 24 hours, or whole days of this machine's calendar ending today."""
    now = now or datetime.now().astimezone()
    if period == "day":
        return (now - timedelta(hours=23)).replace(minute=0, second=0, microsecond=0)
    first = (now - timedelta(days=PERIOD_DAYS[period] - 1)).date()
    return datetime(first.year, first.month, first.day).astimezone()


def usage_rows(period: str, home: Optional[Path] = None) -> dict[str, Any]:
    """Usage since the period began, one row per hour or day, source, model and project."""
    start, path = period_start(period), ledger_path(home)
    answer: dict[str, Any] = {"from": start.isoformat(), "first": None, "rows": []}
    if not path.exists():
        return answer
    bucket = "%Y-%m-%dT%H" if period == "day" else "%Y-%m-%d"
    with closing(_open(path)) as db:
        first = db.execute("SELECT min(at) FROM requests").fetchone()[0]
        answer["first"] = first
        found = db.execute(
            "SELECT strftime(?, at, 'unixepoch', 'localtime') AS bucket, source, model, project, paid, fast, "
            "usd IS NULL AS open, sum(calls), sum(input), sum(output), sum(cache_read), sum(cache_write), "
            "sum(cache_write_1h), sum(usd) FROM requests WHERE at >= ? "
            "GROUP BY bucket, source, model, project, paid, fast, open ORDER BY bucket",
            (bucket, start.timestamp())).fetchall()
    for when, source, model, project, paid, fast, is_open, calls, fresh, out, read, write, hour, usd in found:
        if is_open:
            usd = _price(model, bool(fast), (fresh, out, read, write, hour)) if model.startswith("claude") else None
        answer["rows"].append({
            "at": when, "source": source, "model": model, "project": project, "paid": paid, "requests": calls,
            "input": fresh, "output": out, "cache_read": read, "cache_write": write, "usd": usd})
    return answer
