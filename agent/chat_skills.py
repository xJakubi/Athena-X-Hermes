"""One chat's own skill choices: a ``chat_skills`` key in the session's ``sessions.model_config`` (no schema
change; a compression rotation carries it to the continuation), mapping skill names to a state.

``on``: loadable, and its text is put in front of the model. ``available``: loadable even where the config
disables it. ``off``: hidden and refused by the skill tools. A name with no entry follows the config.

The states are read once per turn and bound around it (:func:`chat_skills_scope`), so every gate that asks
``get_disabled_skill_names`` agrees for the whole turn and a change applies from the next user message. A
running chat keeps its system prompt: what became (un)available reaches the model through
``agent.skills_index_delta``'s note, and :func:`stage_chat_skills_note` adds the text of the ``on`` skills on
the same user-message channel, behind the cached prefix.
"""
from __future__ import annotations

import json
import logging
from contextlib import contextmanager
from typing import Any

from agent.skill_utils import ESSENTIAL_SKILLS, bound_chat_skills, managed_disabled_skill_names
from session_rules.turns import flatten_message_text

logger = logging.getLogger("run_agent")

KEY = "chat_skills"
INHERIT, ON, AVAILABLE, OFF = "inherit", "on", "available", "off"

_NOTE_PREFIX = "[System: The user chose the skills to use in this chat: "
_LOADED_HEAD = ". Full text below for: "
_NOTE_TAIL = (". Follow every chosen skill from this message on, for the rest of the chat. This list replaces any "
              "earlier one: stop following a skill it no longer names.]")
# Paths listed per folder of a skill: one with thousands of assets would add >100 KB to the message.
_MAX_LISTED_FILES = 50


def stored_states(value: Any) -> dict[str, str]:
    """The usable entries of a stored ``chat_skills`` value."""
    return {k: v for k, v in value.items() if v in (ON, AVAILABLE, OFF)} if isinstance(value, dict) else {}


def lock_reason(name: str, state: str, managed: set[str]) -> str | None:
    """Why this chat may not put *name* in *state*: ``essential`` / ``managed``, else None."""
    if state == OFF and name in ESSENTIAL_SKILLS:
        return "essential"
    return "managed" if state in (ON, AVAILABLE) and name in managed else None


def _read(agent: Any) -> dict[str, str]:
    from agent.agent_init_session import agent_interface
    session_id, store, db = getattr(agent, "session_id", None), agent_interface(agent), getattr(agent, "_session_db", None)
    if not session_id or (store is None and db is None):
        return {}
    try:
        states = stored_states(store.sessions.get_model_config_value(session_id, KEY) if store is not None
                               else db.get_session_model_config_value(session_id, KEY))
        managed = managed_disabled_skill_names() if states else set()
    except Exception:
        logger.warning("Session %s: its skill choices could not be read; using the configured skills.",
                       session_id, exc_info=True)
        return {}
    return {name: state for name, state in states.items() if lock_reason(name, state, managed) is None}


@contextmanager
def chat_skills_scope(agent: Any):
    """Bind *agent*'s chat choices for the block. A delegated child keeps its parent's; a block nested in
    the same session's keeps what that turn started with."""
    bound = bound_chat_skills.get()
    session_id = getattr(agent, "session_id", None)
    if bound is not None and (bound[0] == session_id or getattr(agent, "platform", None) == "subagent"):
        yield
        return
    token = bound_chat_skills.set((session_id, _read(agent)))
    try:
        yield
    finally:
        bound_chat_skills.reset(token)


def _notes(messages: Any) -> list[tuple[list[str], list[str]]]:
    """``(chosen, loaded)`` of every note still in the transcript, oldest first."""
    found = []
    for msg in messages or []:
        if not isinstance(msg, dict) or msg.get("role") != "user":
            continue
        sidecar = msg.get("api_content")
        text = sidecar if isinstance(sidecar, str) else flatten_message_text(msg.get("content"))
        if _NOTE_PREFIX not in text:
            continue
        try:
            rest = text.split(_NOTE_PREFIX, 1)[1]
            chosen, end = json.JSONDecoder().raw_decode(rest)
            loaded, _ = json.JSONDecoder().raw_decode(rest[end:].removeprefix(_LOADED_HEAD))
        except ValueError:
            continue
        found.append((chosen, loaded))
    return found


def _load(name: str, task_id: str | None) -> Any:
    from agent.skill_commands import _load_skill_payload
    loaded = _load_skill_payload(name, task_id=task_id)
    if loaded and isinstance(linked := loaded[0].get("linked_files"), dict):
        loaded[0]["linked_files"] = {sub: files[:_MAX_LISTED_FILES] for sub, files in linked.items()}
    return loaded


def stage_chat_skills_note(agent: Any, messages: Any) -> None:
    """Stage the one-shot note when the ``on`` skills differ from what the transcript already tells the
    model. The transcript is the record, so a restart does not repeat a note and a skill whose text a
    compaction dropped is sent again. codex_app_server turns take no context from this channel (as for
    the skills-index note); a delegated child works from its parent's brief."""
    bound = bound_chat_skills.get()
    if (bound is None or getattr(agent, "platform", None) == "subagent"
            or getattr(agent, "api_mode", None) == "codex_app_server"):
        return
    on = sorted(name for name, state in bound[1].items() if state == ON)
    notes = _notes(messages)
    told = notes[-1][0] if notes else []
    if not on and not told:
        return
    loaded = {name for _chosen, names in notes for name in names}
    from agent.skill_commands import _load_skill_blocks
    task_id, blocks, missing = getattr(agent, "session_id", None), [], []
    for name in (n for n in on if n not in loaded):
        block = _load_skill_blocks(
            [name], lambda ident: _load(ident, task_id),
            lambda shown: (f'[The "{shown}" skill, turned on for this chat. Of its files, at most '
                           f"{_MAX_LISTED_FILES} per folder are listed.]"), task_id)[3]
        blocks += block
        if not block:
            missing.append(name)
    if missing:
        logger.warning("Session %s: skill(s) turned on for this chat could not be loaded: %s", task_id, ", ".join(missing))
    chosen = [name for name in on if name not in missing]
    if chosen == told and not blocks:
        return
    fresh = [name for name in chosen if name not in loaded]
    header = f"{_NOTE_PREFIX}{json.dumps(chosen)}{_LOADED_HEAD}{json.dumps(fresh)}{_NOTE_TAIL}"
    agent._chat_skills_note = "\n\n".join([header, *blocks])
