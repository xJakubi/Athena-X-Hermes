"""The profile card: what the user wrote about themselves on their Profile page.

One JSON file per Hermes profile, beside USER.md (``<HERMES_HOME>/memories/profile_card.json``), so it is kept,
exported and left out of distributions the way the memory files are. USER.md is the agent's own notes about the
user; the card is the user's own words, and only :func:`save_card` writes it.

``MemoryStore.load_from_disk`` appends :func:`prompt_block` to the USER.md block it freezes, so a chat carries the
card exactly when it carries USER.md and never re-reads it mid-session.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
from collections.abc import Callable, Mapping
from dataclasses import asdict, dataclass, replace
from pathlib import Path
from typing import Any

from agent.message_sanitization import _sanitize_surrogates
from approval.threat_patterns import INVISIBLE_CHARS, first_threat_message, scan_for_threats
from hermes_constants import get_hermes_home
from utils.files import atomic_json_write
from utils.text import sanitize_display_text
from utils.url_safety import http_url_syntax_error

logger = logging.getLogger(__name__)

TEXT_LIMITS = {"name": 120, "about": 2000, "likes": 2000, "replies": 2000, "notes": 4000}
RESOURCE_LIMITS = {"title": 200, "url": 2000, "note": 500}
MAX_RESOURCES = 50
#: Characters of the whole prompt block, its heading included.
PROMPT_BLOCK_LIMIT = 4000

# GitHub's rule (letters and digits, single hyphens inside), plus the ``_company`` suffix of managed accounts.
_LOGIN = re.compile(r"(?=.{1,39}$)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*(?:_[A-Za-z0-9]+)?")
_GITHUB_ADDRESS = re.compile(r"(?:https?://)?(?:www\.)?github\.com/([^/?#]*)/?", re.IGNORECASE)
_LABELS = {"name": "Name", "about": "About", "likes": "Likes", "replies": "How they like replies", "notes": "Notes"}
_CUT_MARK = " … [cut: too long for the prompt]"
_RULE = "═" * 46
_HEADING = f"{_RULE}\nPROFILE CARD (the user wrote this about themselves on their Profile page)\n{_RULE}"
# Zero-width and bidi characters stay in the stored text (emoji sequences need them) but never reach the model.
_INVISIBLE = dict.fromkeys(map(ord, INVISIBLE_CHARS))
_lock = threading.Lock()


class CardError(ValueError):
    """A refused value; ``field`` names it (``notes``, ``resources[2].url``) and the text can be shown as is."""

    def __init__(self, field: str, problem: str) -> None:
        super().__init__(f"{field}: {problem}")
        self.field = field


@dataclass(frozen=True)
class Resource:
    title: str = ""
    url: str = ""
    note: str = ""


@dataclass(frozen=True)
class ProfileCard:
    name: str = ""
    about: str = ""
    likes: str = ""
    replies: str = ""
    notes: str = ""
    github: str = ""
    resources: tuple[Resource, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {**asdict(self), "resources": [asdict(resource) for resource in self.resources]}


# ── Storage ───────────────────────────────────────────────────────────────────────────────────


def card_path() -> Path:
    return get_hermes_home() / "memories" / "profile_card.json"


def _strings(raw: Any, names: Mapping[str, Any]) -> dict[str, str]:
    """The *names* of a stored object; an absent one is empty and an unknown key is ignored."""
    if not isinstance(raw, dict):
        raise ValueError("not an object")
    values = {name: raw.get(name, "") for name in names}
    if not all(isinstance(value, str) for value in values.values()):
        raise ValueError("a field is not text")
    return values


def _read() -> ProfileCard:
    """The stored card. A file that is not one is moved to ``.bak`` and reads as empty; ``OSError`` for a file that
    exists and cannot be read, which must never be taken for an empty card and saved over."""
    path = card_path()
    try:
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
        fields = _strings(raw, {**TEXT_LIMITS, "github": None})
        rows = raw.get("resources", [])
        if not isinstance(rows, list):
            raise ValueError("resources is not a list")
        return ProfileCard(**fields, resources=tuple(Resource(**_strings(row, RESOURCE_LIMITS)) for row in rows))
    except FileNotFoundError:
        return ProfileCard()
    except ValueError as exc:
        backup = path.with_name(f"{path.name}.bak")
        os.replace(path, backup)
        logger.warning("Unreadable profile card moved to %s; starting with an empty one: %s", backup, exc)
        return ProfileCard()


def load_card() -> ProfileCard:
    with _lock:
        return _read()


def save_card(changes: Any) -> ProfileCard:
    """Merge *changes* into the stored card. Everything is checked before the write, so a refused value
    (:class:`CardError`) saves nothing."""
    if not isinstance(changes, Mapping):
        raise CardError("card", "must be an object")
    with _lock:
        card = _read()
        for field, value in changes.items():
            if (parse := _PARSERS.get(field)) is None:
                raise CardError(str(field), "is not a field of the profile card")
            card = replace(card, **{field: parse(field, value, card)})
        atomic_json_write(card_path(), card.as_dict())
    return card


# ── Validation ────────────────────────────────────────────────────────────────────────────────


def _text(field: str, value: Any, limit: int, *, one_line: bool = False) -> str:
    if not isinstance(value, str):
        raise CardError(field, "must be text")
    text = sanitize_display_text(_sanitize_surrogates(value)).strip()
    if one_line:
        text = " ".join(text.split())
    if len(text) > limit:
        raise CardError(field, f"is too long ({len(text):,} characters; the limit is {limit:,})")
    # The rule for USER.md writes: refused here, where the user can see why, instead of dropped from the prompt later.
    if problem := first_threat_message(text.translate(_INVISIBLE)):
        raise CardError(field, problem)
    return text


def _parse_text(field: str, value: Any, _card: ProfileCard) -> str:
    return _text(field, value, TEXT_LIMITS[field], one_line=field == "name")


def _parse_github(field: str, value: Any, _card: ProfileCard) -> str:
    login = _text(field, value, 200, one_line=True)
    if address := _GITHUB_ADDRESS.fullmatch(login):
        login = address[1]
    login = login.removeprefix("@")
    if login and not _LOGIN.fullmatch(login):
        raise CardError(field, "is not a GitHub user name (use the name in your profile's address, github.com/<name>)")
    return login


def _url_problem(url: str) -> str | None:
    if not url:
        return "is empty"
    if url.lower().startswith(("http://", "https://")):
        return f"is not a valid web address ({problem})" if (problem := http_url_syntax_error(url)) else None
    # A network share is not local, and only looking at one can send the user's Windows credentials to it.
    if url.startswith(("\\\\", "//")) or not Path(url).is_absolute():
        return "must start with http:// or https://, or be the full path of a file or folder on this computer"
    try:
        return None if Path(url).exists() else "names a file or folder that does not exist"
    except OSError as exc:
        return f"cannot be opened ({exc.strerror})"


def _parse_resources(field: str, value: Any, card: ProfileCard) -> tuple[Resource, ...]:
    if not isinstance(value, (list, tuple)):
        raise CardError(field, "must be a list")
    if len(value) > MAX_RESOURCES:
        raise CardError(field, f"has {len(value)} entries; the limit is {MAX_RESOURCES}")
    saved = {resource.url for resource in card.resources}
    resources = []
    for index, row in enumerate(value):
        where = f"{field}[{index}]"
        if not isinstance(row, Mapping):
            raise CardError(where, "must be an object")
        if unknown := set(row) - set(RESOURCE_LIMITS):
            raise CardError(f"{where}.{min(unknown)}", "is not a field of a resource")
        resource = Resource(**{key: _text(f"{where}.{key}", row.get(key, ""), limit, one_line=True)
                               for key, limit in RESOURCE_LIMITS.items()})
        # A saved path whose file has since gone must not block editing the rest of the list.
        if resource.url not in saved and (problem := _url_problem(resource.url)):
            raise CardError(f"{where}.url", problem)
        resources.append(resource)
    return tuple(resources)


_PARSERS: dict[str, Callable[[str, Any, ProfileCard], Any]] = {
    **dict.fromkeys(TEXT_LIMITS, _parse_text), "github": _parse_github, "resources": _parse_resources}


# ── The prompt block ──────────────────────────────────────────────────────────────────────────


def _for_prompt(field: str, text: str) -> str:
    """*text* as the model may see it: the check USER.md entries get when they are loaded, for a file edited by hand."""
    text = _sanitize_surrogates(text).translate(_INVISIBLE).strip()
    if not (findings := scan_for_threats(text, scope="strict")):
        return text
    logger.warning("Profile card field %s left out of the prompt: %s", field, ", ".join(findings))
    return f"[BLOCKED: this field matched threat pattern(s): {', '.join(findings)}. Not loaded.]"


def _resource_line(index: int, resource: Resource) -> str:
    title = f"{resource.title}: " if resource.title else ""
    note = f" ({resource.note})" if resource.note else ""
    return "- " + _for_prompt(f"resources[{index}]", f"{title}{resource.url}{note}")


def _with_resources(body: str, lines: list[str]) -> str:
    """*body* plus as many resource *lines* as fit, first ones first, and how many did not."""
    for shown in range(len(lines), 0, -1):
        left_out = [f"- … and {len(lines) - shown} more"] if shown < len(lines) else []
        block = "\n".join([body, "Resources:", *lines[:shown], *left_out])
        if len(block) <= PROMPT_BLOCK_LIMIT:
            return block
    return body


def render_block(card: ProfileCard) -> str:
    """The card for the system prompt, ``""`` when there is nothing to say (``github`` only feeds the calendar).
    Resources are left out first; then the longest texts are cut, all to one length, so a short one stays whole."""
    texts = {field: text for field in _LABELS if (text := _for_prompt(field, getattr(card, field)))}
    if not texts and not card.resources:
        return ""

    def body(longest: int) -> str:
        return "\n".join([_HEADING, *(
            f"{_LABELS[field]}: {text if len(text) <= longest else text[:longest].rstrip() + _CUT_MARK}"
            for field, text in texts.items())])

    longest = PROMPT_BLOCK_LIMIT
    while len(block := body(longest)) > PROMPT_BLOCK_LIMIT:
        longest -= 50
    return _with_resources(block, [_resource_line(i, resource) for i, resource in enumerate(card.resources)])


def prompt_block() -> str:
    """:func:`render_block` of the stored card. A card that cannot be read never stops a chat from starting."""
    try:
        return render_block(load_card())
    except OSError as exc:
        logger.warning("Profile card could not be read, so this chat starts without it: %s", exc)
        return ""
