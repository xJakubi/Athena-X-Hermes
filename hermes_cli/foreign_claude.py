"""Whole Claude Code chats for the desktop importer: their own names and dates, the chats they started, their subagent
runs, and where Claude Code compacted them. Logs are only read, one line at a time: a long chat's log is gigabytes,
nearly all of it pictures, tool output and request copies that never become history here."""

from __future__ import annotations

import json
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Iterator, Optional

from session_rules.turns import LEGACY_SUMMARY_PREFIX

SOURCE = "claude-code"
_TITLE_MAX = 120
# Text Claude Code puts into user messages by itself: removed, and what the user typed beside it stays.
_INJECTED = re.compile(
    r"<(system-reminder|task-notification|command-name|command-message|command-args|local-command-stdout|"
    r"local-command-stderr|local-command-caveat)\b[^>]*>.*?</\1>", re.DOTALL)
_PASTE_TAG = re.compile(r"</?pasted_content\b[^>]*>")
_FILE_LIST = re.compile(r"(?im)^#{1,6}\s*My request:\s*$")
_INTERRUPTED = re.compile(r"\[Request interrupted by user[^\]]*\]")
# Copies of what was sent to the model. They are most of a log and hold nothing the messages do not.
_REQUEST_COPY = '{"type":"api-request'


@dataclass
class Message:
    role: str
    parts: list[str] = field(default_factory=list)
    tools: Counter = field(default_factory=Counter)
    timestamp: Optional[float] = None
    compacted: bool = False

    def close_tools(self) -> None:
        """Turn the tools run since the last text into one line."""
        if self.tools:
            names = ", ".join(name if count == 1 else f"{name} ×{count}" for name, count in self.tools.most_common())
            total = sum(self.tools.values())
            self.parts.append(f"[ran {'a tool' if total == 1 else f'{total} tools'}: {names}]")
            self.tools = Counter()

    def row(self) -> dict[str, Any]:
        self.close_tools()
        row: dict[str, Any] = {"role": self.role, "content": "\n\n".join(self.parts)}
        if self.timestamp is not None:
            row["timestamp"] = self.timestamp
        if self.compacted:
            row |= {"active": 0, "compacted": 1}
        return row


@dataclass
class Chat:
    path: Path
    foreign_id: str
    title: Optional[str] = None
    cwd: Optional[str] = None
    started_by: Optional[str] = None  # foreign id of the chat that launched this one
    automated: bool = False  # `claude -p` and SDK runs: nobody typed them
    started_at: Optional[float] = None
    ended_at: Optional[float] = None
    messages: list[Message] = field(default_factory=list)

    @property
    def session_id(self) -> str:
        return f"claude-{self.foreign_id}"

    def first_line(self) -> str:
        for message in self.messages:
            if message.role == "user" and (text := "\n".join(message.parts).strip()):
                # Attachments come as a file list with the request below it.
                text = _FILE_LIST.split(text, maxsplit=1)[-1].strip() or text
                return text.partition("\n")[0].lstrip("# ").strip()
        return ""


def _lines(path: Path) -> Iterator[dict[str, Any]]:
    try:
        with open(path, encoding="utf-8-sig", errors="replace") as log:
            for line in log:
                if line.startswith(_REQUEST_COPY):
                    continue
                try:
                    entry = json.loads(line)
                except ValueError:  # the line being written right now, or a damaged one
                    continue
                if isinstance(entry, dict):
                    yield entry
    except OSError:
        return


def _epoch(value: Any) -> Optional[float]:
    try:
        return datetime.fromisoformat(value).timestamp()
    except (TypeError, ValueError):
        return None


def _typed(text: str) -> str:
    return _INTERRUPTED.sub("", _PASTE_TAG.sub("", _INJECTED.sub("", text))).strip()


def _blocks(content: Any) -> list[dict[str, Any]]:
    if isinstance(content, str):
        return [{"type": "text", "text": content}]
    return [block for block in content if isinstance(block, dict)] if isinstance(content, list) else []


def _started_by(entry: dict[str, Any], own_id: str) -> Optional[str]:
    for source in entry.get("sessions") or ():
        if (isinstance(source, dict) and source.get("type") == "claude_code_session" and source.get("via") == "launch"
                and isinstance(source.get("id"), str) and source["id"] != own_id):
            return source["id"]
    return None


def read_chat(path: Path, *, subagent: bool = False) -> Chat:
    chat = Chat(path, path.stem)
    messages = chat.messages
    for entry in _lines(path):
        kind = entry.get("type")
        if kind == "custom-title":
            chat.title = str(entry.get("customTitle") or "").strip() or chat.title
        elif kind == "summary" and not chat.title:
            chat.title = str(entry.get("summary") or "").strip() or None
        elif kind == "derived-from":
            chat.started_by = _started_by(entry, chat.foreign_id) or chat.started_by
        if kind not in ("user", "assistant") or entry.get("isMeta") or bool(entry.get("isSidechain")) != subagent:
            continue
        if chat.cwd is None and isinstance(entry.get("cwd"), str):
            chat.cwd = entry["cwd"]
        chat.automated = chat.automated or str(entry.get("entrypoint") or "").startswith("sdk")
        when = _epoch(entry.get("timestamp"))
        if when is not None:
            chat.started_at = when if chat.started_at is None else min(chat.started_at, when)
            chat.ended_at = when if chat.ended_at is None else max(chat.ended_at, when)
        body = entry.get("message")
        blocks = _blocks(body.get("content") if isinstance(body, dict) else None)

        if entry.get("isCompactSummary"):
            # From here Claude Code went on from this summary alone, and so does the import: what came before stays
            # readable in the chat without being sent to a model again.
            messages[:] = [message for message in messages if not message.parts or not _is_summary(message)]
            for message in messages:
                message.compacted = True
            text = "\n".join(str(block.get("text") or "") for block in blocks if block.get("type") == "text")
            messages.append(Message("user", [f"{LEGACY_SUMMARY_PREFIX}\n{text.strip()}"], timestamp=when))
            continue

        for block in blocks:
            text, tool = "", None
            if block.get("type") == "text":
                text = str(block.get("text") or "")
                text = _typed(text) if kind == "user" else text.strip()
            elif block.get("type") == "image" and kind == "user":
                text = "[image]"
            elif block.get("type") == "tool_use" and kind == "assistant":
                tool = str(block.get("name") or "tool")
            if text or tool:
                _add(messages, kind, text, tool, when)
    return chat


def _is_summary(message: Message) -> bool:
    return message.role == "user" and message.parts[0].startswith(LEGACY_SUMMARY_PREFIX)


def _add(messages: list[Message], role: str, text: str, tool: Optional[str], when: Optional[float]) -> None:
    """Append to the open message, or open the next one: roles must alternate among the messages a model still gets."""
    last = messages[-1] if messages and not messages[-1].compacted else None
    if last is None and role == "assistant":
        last = Message("user", ["(this part of the conversation starts with a reply)"], timestamp=when)
        messages.append(last)
    if last is not None and last.role == role and _is_summary(last):
        messages.append(Message("assistant", ["Continuing from that summary."], timestamp=when))
        last = None
    if last is None or last.role != role:
        last = Message(role, timestamp=when)
        messages.append(last)
    if tool:
        last.tools[tool] += 1
    else:
        last.close_tools()
        last.parts.append(text)


def subagent_logs(path: Path) -> list[Path]:
    """The runs this chat handed to subagents, workflow steps included."""
    folder = path.with_suffix("") / "subagents"
    return sorted(folder.rglob("agent-*.jsonl")) if folder.is_dir() else []


def read_subagent(path: Path) -> Chat:
    run = read_chat(path, subagent=True)
    try:
        meta = json.loads(path.with_suffix(".meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        meta = {}
    run.title = str(meta.get("description") or "").strip() or run.first_line() or path.stem
    return run


def _payload(chat: Chat, session_id: str, title: str, **extra: Any) -> dict[str, Any]:
    return {"id": session_id, "title": title, "started_at": chat.started_at,
            # Resume refuses a folder that is gone.
            "cwd": chat.cwd if chat.cwd and Path(chat.cwd).is_dir() else None,
            "messages": [message.row() for message in chat.messages], **extra}


def _free_title(title: str, taken: set[str], persistence: Any) -> str:
    """Titles are unique in a profile, and subagents are often given the same task name."""
    title = " ".join(title.split())[:_TITLE_MAX] or "Claude Code chat"
    candidate, number = title, 2
    while candidate in taken or persistence.sessions.get_by_title(candidate) is not None:
        candidate, number = f"{title} #{number}", number + 1
    taken.add(candidate)
    return candidate


@dataclass(frozen=True)
class Imported:
    session_id: str
    already_imported: bool
    subchats: int


def _store(persistence: Any, rows: list[dict[str, Any]]) -> int:
    result = persistence.maintenance.import_sessions(rows)
    if not result.ok:
        first = result.errors[0]
        raise ValueError(first["error"] if isinstance(first, dict) else str(first))
    return result.imported


def import_chat(path: Path, persistence: Any) -> Imported:
    """Copy one chat and its subagent runs. Ids come from Claude Code's own, so a second import only adds what is new."""
    chat = read_chat(path)
    if not any(message.parts or message.tools for message in chat.messages):
        raise ValueError("This session has no readable conversation messages")
    sid, taken = chat.session_id, set()
    known = persistence.sessions.get(sid) is not None
    if not known:
        # The chat that started this one: the sidebar nests it there once both are here.
        parent = f"claude-{chat.started_by}" if chat.started_by else None
        _store(persistence, [_payload(
            chat, sid, _free_title(chat.title or chat.first_line(), taken, persistence), source=SOURCE,
            **({"parent_session_id": parent, "model_config": {"_branched_from": parent}} if parent else {}))])

    added = 0
    for log in subagent_logs(path):
        run_id = f"{sid}-{log.stem.removeprefix('agent-')}"
        if persistence.sessions.get(run_id) is not None:
            continue
        run = read_subagent(log)
        if run.messages:
            added += _store(persistence, [_payload(
                run, run_id, _free_title(run.title or log.stem, taken, persistence), source="subagent",
                parent_session_id=sid, model_config={"_delegate_from": sid}, ended_at=run.ended_at or run.started_at,
                end_reason="agent_close")])
    return Imported(sid, known, added)
