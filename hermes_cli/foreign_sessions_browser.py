"""Backend-local discovery and previews for the desktop session importer."""

import hashlib
import re
import socket
from pathlib import Path

from hermes_cli import foreign_claude
from hermes_cli.foreign_sessions import _SOURCE_DB_NAMES, _SOURCE_LABELS, _SOURCES, _parser, _walk
from persistence.housekeeping.maintenance import ForeignOrigin, ForeignTurn

MAX_LOG_BYTES = 32 * 1024 * 1024
# What the list shows of a Claude Code log, by path, change time and size: reading every log again takes seconds.
_claude_rows: dict[tuple, dict] = {}


def _display_title(parsed, source):
    # Codex attachment envelopes put the actual request after a file listing.
    # Keep the history intact; only the browser's display title skips that header.
    first_user = next((turn["content"] for turn in parsed["turns"] if turn["role"] == "user"), "")
    request = re.split(r"(?im)^#{1,6}\s*My request:\s*$", first_user, maxsplit=1)
    title = request[-1].strip().splitlines()[0] if len(request) > 1 and request[-1].strip() else parsed["title_guess"]
    return (title or _SOURCE_LABELS[source]).lstrip("# ")[:180]


def _candidates(source=None):
    """``(mtime, handle, source, path, size)`` rows across sources, newest first. The handle is
    the only identifier handed to the client; a request can never name a path."""
    if source is not None and source not in _SOURCES:
        raise ValueError("Unknown session source")
    rows = [(st.st_mtime, _handle(name, path), name, path, st.st_size)
            for name in _SOURCES if source in (None, name) for path, st in _walk(name)]
    return sorted(rows, key=lambda row: (row[0], row[1]), reverse=True)


def _parse(candidate):
    _, _, source, path, size = candidate
    if source == "claude":
        return _parse_claude(path)
    if size > MAX_LOG_BYTES:
        raise ValueError("This log exceeds the 32 MB preview and import limit")
    parsed = _parser(source)(path)
    if not parsed["turns"]:
        raise ValueError("This session has no readable conversation messages")
    return parsed


def _handle(source, path):
    return hashlib.sha256(f"{source}:{path}".encode()).hexdigest()


def _parse_claude(path):
    chat = foreign_claude.read_chat(path)
    turns = [message.row() for message in chat.messages]
    if not turns:
        raise ValueError("This session has no readable conversation messages")
    return {"turns": turns, "cwd": chat.cwd, "title_guess": chat.title or chat.first_line(),
            "session_id": chat.foreign_id, "chat": chat}


def _claude_row(candidate):
    mtime, handle, name, path, size = candidate
    key = (str(path), mtime, size)
    if key not in _claude_rows:
        parsed = _parse_claude(path)
        chat = parsed["chat"]
        started_by = path.with_name(f"{chat.started_by}.jsonl") if chat.started_by else None
        if started_by and not started_by.exists():
            # Started from a chat about another folder.
            started_by = next(path.parent.parent.glob(f"*/{chat.started_by}.jsonl"), None)
        _claude_rows[key] = {
            "id": handle, "source": name, "label": _SOURCE_LABELS[name],
            "title": (parsed["title_guess"] or _SOURCE_LABELS[name])[:180], "cwd": chat.cwd,
            # The file changes when Claude Code only opens the chat; its last message is the date that means something.
            "mtime": chat.ended_at or mtime, "turn_count": len(parsed["turns"]),
            "excerpt": chat.first_line()[:200], "session_id": chat.session_id, "automated": chat.automated,
            "started_by": _handle(name, started_by) if started_by else None}
    return {**_claude_rows[key], "subchats": len(foreign_claude.subagent_logs(path))}


def resolve_foreign_session(handle):
    if not isinstance(handle, str) or len(handle) != 64:
        raise ValueError("Unknown session. Refresh the list and try again")
    for candidate in _candidates():
        if candidate[1] == handle:
            return candidate, _parse(candidate)
    raise ValueError("Session no longer available. Refresh the list and try again")


def list_foreign_sessions(source=None, offset=0, limit=25, *, persistence=None):
    if not isinstance(offset, int) or offset < 0 or not isinstance(limit, int) or not 1 <= limit <= 50:
        raise ValueError("Invalid session page")
    candidates = _candidates(source)
    rows, unreadable = [], 0
    # Page candidates before parsing. Empty or oversized logs cannot turn a
    # request for 25 rows into an unbounded transcript scan.
    for candidate in candidates[offset:offset + limit]:
        mtime, handle, name, _, _ = candidate
        try:
            if name == "claude":
                row = _claude_row(candidate)
                known = persistence is not None and persistence.sessions.get(row["session_id"]) is not None
                rows.append({**row, "imported": row["session_id"] if known else None})
                continue
            parsed = _parse(candidate)
        except (ValueError, OSError):
            unreadable += 1
            continue
        rows.append({"id": handle, "source": name, "label": _SOURCE_LABELS[name],
                     "title": _display_title(parsed, name),
                     "cwd": parsed["cwd"], "mtime": mtime, "turn_count": len(parsed["turns"]),
                     "excerpt": parsed["turns"][0]["content"][:200]})
    next_offset = offset + limit
    return {"sessions": rows, "next_offset": next_offset if next_offset < len(candidates) else None,
            "host": socket.gethostname(), "unreadable": unreadable}


def _claude_candidate(handle):
    return next((candidate for candidate in _candidates("claude") if candidate[1] == handle), None)


def list_subchats(session_id, persistence):
    """The finished and running subagent chats a chat owns, newest first."""
    records = [persistence.sessions.get(sid) for sid in persistence.lineage.delegate_descendant_ids(session_id)]
    rows = [{"id": record.session_id, "title": record.title or "", "started_at": record.started_at,
             "ended_at": record.ended_at, "message_count": record.message_count}
            for record in records if record is not None and record.message_count]
    return sorted(rows, key=lambda row: row["started_at"], reverse=True)


def foreign_origin(candidate, parsed):
    return {"tool": _SOURCE_DB_NAMES[candidate[2]], "path": str(candidate[3]),
            "foreign_session_id": parsed["session_id"]}


def preview_foreign_session(handle, db, *, persistence=None):
    candidate, parsed = resolve_foreign_session(handle)
    existing = persistence.maintenance.find_foreign_import(ForeignOrigin(**foreign_origin(candidate, parsed)))
    # A bounded preview avoids mounting thousands of messages in the renderer.
    messages = [{"role": turn["role"], "content": turn["content"][:8000]} for turn in parsed["turns"][-40:]]
    if existing is None and candidate[2] == "claude" and persistence.sessions.get(parsed["chat"].session_id) is not None:
        existing = parsed["chat"].session_id
    return {"messages": messages, "total": len(parsed["turns"]),
            "truncated": len(parsed["turns"]) > 40 or any(len(turn["content"]) > 8000 for turn in parsed["turns"][-40:]),
            "already_imported": existing, "cwd": parsed["cwd"]}


def import_browser_session(handle, db, profile, *, persistence=None):
    if claude := _claude_candidate(handle):
        done = foreign_claude.import_chat(claude[3], persistence)
        return {"session_id": done.session_id, "already_imported": done.already_imported, "subchats": done.subchats}
    candidate, parsed = resolve_foreign_session(handle)
    cwd = parsed["cwd"]
    result = persistence.maintenance.import_foreign_history(
        ForeignOrigin(**foreign_origin(candidate, parsed)),
        [ForeignTurn(turn["role"], turn["content"]) for turn in parsed["turns"]],
        title=_display_title(parsed, candidate[2]), cwd=cwd if cwd and Path(cwd).is_dir() else None, profile=profile)
    return {"session_id": result.session_id, "already_imported": result.already_imported}
