"""Contracts for the Profile page (``methods_profile_page.py``): the card the user writes about themselves and the
activity calendar. "Profile" here is the person; ``profiles.*`` are the agents, and ``profile`` picks the agent whose
card and chats these are.

A refused value answers ``4074`` with a message that can be shown as is and ``data.field`` naming it
(``notes``, ``resources[2].url``, ``days``). ``5074``: the card or the session store could not be read or written.
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from .base import Params, Result
from .common import ProfileParams
from .config_free_tier_control import ProviderUsageWindow
from .registry import method


class ProfileResource(Result):
    title: str = ""
    url: str  # http(s), or the full path of a file or folder on the gateway's machine
    note: str = ""


class ProfileCard(Result):
    """Every text is empty until the user fills it in. Limits, in characters: name 120; about, likes and replies 2000;
    notes 4000; 50 resources of title 200, url 2000, note 500."""

    name: str
    about: str
    likes: str
    replies: str  # how the user likes replies
    notes: str
    github: str  # a login, never an address
    resources: list[ProfileResource]


class ProfileCardResult(Result):
    card: ProfileCard


method("profile_card.get", params=ProfileParams, result=ProfileCardResult,
       doc="What the user wrote about themselves on their Profile page; new chats carry it in the system prompt.")


class ProfileResourceInput(Params):
    title: str = ""
    url: str
    note: str = ""


class ProfileCardChanges(Params):
    """The fields to change; an absent one stays as it is, ``""`` or ``[]`` clears it."""

    name: str = ""
    about: str = ""
    likes: str = ""
    replies: str = ""
    notes: str = ""
    github: str = ""  # a login or a pasted https://github.com/<login>
    resources: list[ProfileResourceInput] = Field(default_factory=list)  # replaces the whole list


class ProfileCardSetParams(ProfileParams):
    card: ProfileCardChanges


method("profile_card.set", params=ProfileCardSetParams, result=ProfileCardResult,
       doc="Merge the given fields into the card and answer with all of it. All or nothing. Applies to new chats.")


class ActivityCalendarParams(ProfileParams):
    days: int = Field(default=371, ge=1, le=371)
    refresh: bool = False  # ask GitHub again even when its numbers are less than an hour old


class ActivityDay(Result):
    date: str  # YYYY-MM-DD on the gateway machine's calendar
    github: int | None  # null: unknown
    hermes: int


class GitHubActivity(Result):
    """``error`` is a sentence for the user; the days then hold the last numbers fetched, or null. ``fetched_at`` is
    when the numbers shown were read (epoch seconds), null when there are none."""

    login: str
    total: int
    error: str | None
    fetched_at: float | None


class HermesActivity(Result):
    total: int


class ActivityCalendarResult(Result):
    from_: str = Field(alias="from")  # ``from`` is a keyword
    to: str
    days: list[ActivityDay]  # consecutive, oldest first, ending today
    github: GitHubActivity
    hermes: HermesActivity


method("activity.calendar", params=ActivityCalendarParams, result=ActivityCalendarResult,
       doc="Per day, the GitHub contributions of the card's login and the messages the user sent in Hermes. A GitHub "
           "failure is reported in ``github.error``, never as an error of the call.")


# ── usage.plan_limits, usage.report ───────────────────────────────────────────────────────────


class CopilotPlan(Result):
    """The GitHub Copilot plan's month, for the whole account. ``unit``: ``credits`` ($0.01 each) or ``requests``.
    ``goes_on``: past the included amount work continues and is billed."""

    used: float
    included: float
    used_percent: float
    resets_at: str | None
    unit: str
    goes_on: bool
    as_of: float
    stale: bool


class PlanLimitsResult(Result):
    """``windows`` is empty for a login without a plan (an API key) or before the first reading. ``stale``: the last
    good reading is too old to be trusted as current; ``as_of`` (epoch seconds) says from when it is. ``copilot`` is
    null without a signed-in Copilot CLI."""

    windows: list[ProviderUsageWindow]
    as_of: float | None
    stale: bool
    copilot: CopilotPlan | None


method("usage.plan_limits", params=ProfileParams, result=PlanLimitsResult,
       doc="How much of the Claude plan's limits is used (the weekly cap and any cap on one model family) and of the "
           "GitHub Copilot plan's month, and when each starts over. Each is read at most every two minutes.")


class UsageReportParams(ProfileParams):
    period: Literal["day", "week", "month", "year"] = "month"


class UsageRow(Result):
    """One hour (``day``) or day of one model in one project. ``usd`` is what the tokens cost at API prices, null when
    no price is known. ``paid``: ``plan`` (a subscription covers it), ``key`` (billed to an API key), ``local``."""

    at: str  # YYYY-MM-DD, or YYYY-MM-DDTHH; this machine's time
    source: Literal["claude-code", "copilot", "hermes"]
    model: str
    project: str
    paid: Literal["plan", "key", "local"]
    requests: int
    input: int
    output: int
    cache_read: int
    cache_write: int
    usd: float | None


class UsageReportResult(Result):
    """``reading`` is 0 to 1 while logs are still being read, so ask again; null once everything is counted.
    ``first`` is when the oldest counted request was made. ``eur_per_usd`` is null without an exchange rate."""

    from_: str = Field(alias="from")
    first: float | None
    rows: list[UsageRow]
    reading: float | None
    eur_per_usd: float | None
    eur_date: str | None


method("usage.report", params=UsageReportParams, result=UsageReportResult,
       doc="What every model request on the gateway's machine was worth: Claude Code, the Copilot CLI and Hermes. Counts "
           "what is new in their logs in the background and answers with what is counted so far.")
