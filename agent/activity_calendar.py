"""The Profile page's calendar: per day, GitHub contributions and the messages the user sent in Hermes.

GitHub's numbers come from the public contributions page of the profile card's login (HTML, no token). GitHub answers
a range with the whole calendar year it ends in, so each year of the window is one request. The result is kept in
``<HERMES_HOME>/cache/github_contributions.json`` for an hour; when a fetch fails the last one is served with the
reason in ``error``, whatever its age.

Hermes's numbers are ``UsageAnalytics.user_messages_by_day``. Days are the machine's own calendar days on both sides:
the store groups by the process timezone, and GitHub's cells are plain dates.
"""

from __future__ import annotations

import logging
import re
import time
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

from hermes_constants import get_hermes_home
from persistence.conversation.sessions import INTERNAL_LISTING_SOURCES
from utils.files import atomic_json_write, read_json_or_empty
from utils.url_safety import SSRFConnectionBlocked, create_ssrf_safe_client, is_safe_url

logger = logging.getLogger(__name__)

MAX_DAYS = 371  # 53 weeks: the grid's full width whatever weekday today is
CACHE_SECONDS = 3600
_TIMEOUT_SECONDS = 8.0
_PAGE = "https://github.com/users/{login}/contributions?from={start}&to={end}"
_COUNT = re.compile(r"\s*(No|[\d,]+) contributions?\b")

#: Sessions nobody types into: schedulers, workers, integrations, other agents and event sources. Subagent runs are
#: left out by the read itself, from their markers.
AUTOMATED_SOURCES = (*INTERNAL_LISTING_SOURCES, "cron", "subagent", "bot_room", "a2a", "webhook", "curator", "batch")


class GitHubUnavailable(Exception):
    """Why GitHub's numbers could not be read, as a sentence for the user."""


@dataclass(frozen=True)
class Contributions:
    """``days`` maps ISO dates to counts; ``fetched_at`` is when they were read (``None``: never)."""

    days: Mapping[str, int] = field(default_factory=dict)
    error: str | None = None
    fetched_at: float | None = None


# ── GitHub ────────────────────────────────────────────────────────────────────────────────────


class _CalendarPage(HTMLParser):
    """``data-date`` cells by element id, and the text of each cell's ``<tool-tip for=id>``."""

    def __init__(self) -> None:
        super().__init__()
        self.dates: dict[str, str] = {}
        self.tips: dict[str, str] = {}
        self._tip: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if (day := values.get("data-date")) and (cell := values.get("id")):
            self.dates[cell] = day
        elif tag == "tool-tip":
            self._tip = values.get("for")

    def handle_endtag(self, tag: str) -> None:
        if tag == "tool-tip":
            self._tip = None

    def handle_data(self, data: str) -> None:
        if self._tip:
            self.tips[self._tip] = self.tips.get(self._tip, "") + data


def parse_contributions(html: str) -> dict[str, int]:
    """Contributions per ISO date. A cell without a readable count is left out, so it shows as unknown, not as zero."""
    page = _CalendarPage()
    page.feed(html)
    page.close()
    counts = {}
    for cell, day in page.dates.items():
        if match := _COUNT.match(page.tips.get(cell, "")):
            counts[day] = 0 if match[1] == "No" else int(match[1].replace(",", ""))
    return counts


def _refusal(status: int, login: str) -> str:
    if status == 404:
        return f"GitHub has no personal account named {login}."
    if status == 429:
        return "GitHub is limiting requests right now. Try again in a few minutes."
    return f"GitHub answered with an error ({status}). Try again later."


def _get_page(client: httpx.Client, url: str, login: str) -> str:
    unreachable = "GitHub could not be reached. Check your internet connection."
    if not is_safe_url(url):  # also what a failed name lookup answers
        raise GitHubUnavailable(unreachable)
    try:
        response = client.get(url)
    except httpx.TimeoutException as exc:
        raise GitHubUnavailable("GitHub took too long to answer. Try again later.") from exc
    except (httpx.HTTPError, SSRFConnectionBlocked) as exc:
        logger.info("GitHub contributions fetch failed: %s", type(exc).__name__)
        raise GitHubUnavailable(unreachable) from exc
    if response.status_code != 200:
        raise GitHubUnavailable(_refusal(response.status_code, login))
    return response.text


def fetch_contributions(login: str, start: date, end: date) -> dict[str, int]:
    """Contributions of every day GitHub returns for ``start`` .. ``end`` (at least those), one request per year."""
    counts: dict[str, int] = {}
    with create_ssrf_safe_client(timeout=_TIMEOUT_SECONDS, follow_redirects=False,
                                 headers={"Accept": "text/html", "Accept-Language": "en"}) as client:
        for year in range(end.year, start.year - 1, -1):
            first, last = max(start, date(year, 1, 1)), min(end, date(year, 12, 31))
            url = _PAGE.format(login=quote(login, safe=""), start=first, end=last)
            if not (page := parse_contributions(_get_page(client, url, login))):
                raise GitHubUnavailable(f"GitHub shows no contribution calendar for {login}.")
            counts.update(page)
    return counts


def _cache_path() -> Path:
    return get_hermes_home() / "cache" / "github_contributions.json"


def _cached(login: str) -> Contributions:
    """The last fetch for *login*, empty when there is none or the file is not one of ours."""
    stored = read_json_or_empty(_cache_path())
    days, fetched_at = stored.get("days"), stored.get("fetched_at")
    if (stored.get("login") != login.lower() or not isinstance(fetched_at, (int, float)) or not isinstance(days, dict)
            or not all(type(count) is int for count in days.values())):
        return Contributions()
    return Contributions(days, fetched_at=float(fetched_at))


def github_contributions(login: str, today: date, *, refresh: bool = False) -> Contributions:
    """*login*'s contributions for the longest window ending *today*, from the cache while it is fresh."""
    if not login:
        return Contributions()
    cached, now = _cached(login), time.time()
    if (not refresh and cached.fetched_at is not None and 0 <= now - cached.fetched_at < CACHE_SECONDS
            and today.isoformat() in cached.days):  # a new year starts on a page the cache has not seen
        return cached
    try:
        days = fetch_contributions(login, today - timedelta(days=MAX_DAYS - 1), today)
    except GitHubUnavailable as exc:
        return Contributions(cached.days, str(exc), cached.fetched_at)
    atomic_json_write(_cache_path(), {"login": login.lower(), "fetched_at": now, "days": days}, indent=None)
    return Contributions(days, fetched_at=now)


# ── The calendar ──────────────────────────────────────────────────────────────────────────────


def calendar_dates(days: int) -> list[date]:
    """*days* consecutive days, oldest first, ending today on this machine's clock."""
    today = datetime.now().astimezone().date()
    return [today - timedelta(days=ago) for ago in range(days - 1, -1, -1)]


def messages_sent(analytics: Any, first: date) -> dict[str, int]:
    """Messages the user sent per ISO date since the start of *first*; *analytics* is the store's ``UsageAnalytics``."""
    midnight = datetime(first.year, first.month, first.day).timestamp()  # naive on purpose: local time
    rows = analytics.user_messages_by_day(since=midnight, exclude_sources=AUTOMATED_SOURCES)
    return {row["day"]: row["messages"] for row in rows}


def build_calendar(dates: list[date], sent: Mapping[str, int], login: str, github: Contributions) -> dict[str, Any]:
    """The ``activity.calendar`` result."""
    names = [day.isoformat() for day in dates]
    contributions, messages = [github.days.get(day) for day in names], [sent.get(day, 0) for day in names]
    return {
        "from": names[0], "to": names[-1],
        "days": [{"date": day, "github": theirs, "hermes": ours}
                 for day, theirs, ours in zip(names, contributions, messages, strict=True)],
        "github": {"login": login, "total": sum(count or 0 for count in contributions), "error": github.error,
                   "fetched_at": github.fetched_at},
        "hermes": {"total": sum(messages)},
    }
