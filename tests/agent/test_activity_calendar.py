"""GitHub's half of the Profile page's calendar (``agent/activity_calendar.py``), against a fake github.com that answers
the way the real page does: a range gets the whole calendar year it ends in."""

from __future__ import annotations

import json
import re
from datetime import date, timedelta

import httpx
import pytest

from agent import activity_calendar as calendar

TODAY = date(2026, 1, 3)
YEARS = 3  # 371 days back from January 3rd is December 29th, 2024


class FakeGitHub:
    def __init__(self) -> None:
        self.counts = {"2025-12-31": 1204, "2026-01-01": 1, "2026-01-03": 7}
        self.requests: list[httpx.URL] = []
        self.answer: httpx.Response | Exception | None = None

    def page(self, year: int) -> str:
        """Cells first, tool-tips after them, as GitHub renders its table."""
        day, cells, tips = date(year, 1, 1), [], []
        while day.year == year:
            count = self.counts.get(day.isoformat(), 0)
            words = f"{count:,}" if count else "No"
            cells.append(f'<td tabindex="0" data-date="{day}" id="contribution-day-component-{day}" data-level="1" class="ContributionCalendar-day"></td>')
            tips.append(f'<tool-tip id="tooltip-{day}" for="contribution-day-component-{day}" popover="manual">'
                        f'{words} contribution{"" if count == 1 else "s"} on {day:%B} {day.day}.</tool-tip>')
            day += timedelta(days=1)
        return f"<h2>contributions in {year}</h2><table><tr>{''.join(cells)}</tr></table>{''.join(tips)}"

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request.url)
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer or httpx.Response(200, text=self.page(int(request.url.params["to"][:4])))


@pytest.fixture
def github(tmp_path, monkeypatch, public_dns):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    fake = FakeGitHub()
    monkeypatch.setattr(calendar, "create_ssrf_safe_client",
                        lambda **kwargs: httpx.Client(transport=httpx.MockTransport(fake.handle), **kwargs))
    return fake


def test_counts_are_read_from_the_tooltips_and_an_unreadable_cell_is_unknown():
    html = ('<td data-date="2026-01-01" id="a"></td><td data-date="2026-01-02" id="b"></td><td data-date="2026-01-03" id="c"></td>'
            '<td data-date="2026-01-04" id="d"></td><tool-tip for="a">No contributions on January 1st.</tool-tip>'
            '<tool-tip for="b">1 contribution on January 2nd.</tool-tip><tool-tip for="c">\n 1,204 contributions on January 3rd.</tool-tip>')
    assert calendar.parse_contributions(html) == {"2026-01-01": 0, "2026-01-02": 1, "2026-01-03": 1204}


def test_the_window_is_filled_across_the_year_boundary(github):
    found = calendar.github_contributions("torvalds", TODAY)
    result = calendar.build_calendar([TODAY - timedelta(days=ago) for ago in (3, 2, 1, 0)], {"2026-01-02": 5}, "torvalds", found)
    assert result["days"] == [
        {"date": "2025-12-31", "github": 1204, "hermes": 0}, {"date": "2026-01-01", "github": 1, "hermes": 0},
        {"date": "2026-01-02", "github": 0, "hermes": 5}, {"date": "2026-01-03", "github": 7, "hermes": 0}]
    assert (result["from"], result["to"]) == ("2025-12-31", "2026-01-03")
    assert result["github"] == {"login": "torvalds", "total": 1212, "error": None, "fetched_at": found.fetched_at}
    assert result["hermes"] == {"total": 5}
    assert len(github.requests) == YEARS, "one request for each year the longest window touches"
    assert all(re.fullmatch(r"https://github\.com/users/torvalds/contributions\?from=[\d-]{10}&to=[\d-]{10}", str(url))
               for url in github.requests)


def test_an_empty_login_asks_nobody(github):
    assert calendar.github_contributions("", TODAY) == calendar.Contributions()
    assert github.requests == []


def test_the_cache_answers_for_an_hour_for_that_login_only(github, monkeypatch):
    now = 1_767_400_000.0
    monkeypatch.setattr(calendar.time, "time", lambda: now)

    def requests_for(login: str, **kwargs) -> int:
        before = len(github.requests)
        calendar.github_contributions(login, TODAY, **kwargs)
        return len(github.requests) - before

    assert requests_for("torvalds") == YEARS
    now += calendar.CACHE_SECONDS - 1
    assert requests_for("Torvalds") == 0
    assert requests_for("torvalds", refresh=True) == YEARS
    assert requests_for("gvanrossum") == YEARS
    now += calendar.CACHE_SECONDS
    assert requests_for("gvanrossum") == YEARS
    calendar._cache_path().write_text("not json")
    assert requests_for("gvanrossum") == YEARS
    assert calendar.github_contributions("gvanrossum", date(2027, 1, 1)).days["2027-01-01"] == 0, "a new year is not in the cached pages"


@pytest.mark.parametrize("answer, words", [
    (httpx.ConnectError("no route"), "could not be reached"),
    (httpx.ReadTimeout("slow"), "too long"),
    (httpx.Response(404), "no personal account named torvalds"),
    (httpx.Response(429), "limiting"),
    (httpx.Response(302, headers={"location": "http://169.254.169.254/"}), "302"),
    (httpx.Response(200, text="<html>Sign in</html>"), "no contribution calendar"),
])
def test_a_failed_fetch_reports_why_and_keeps_the_last_numbers(github, answer, words):
    github.answer = answer
    failed = calendar.github_contributions("torvalds", TODAY)
    assert words in failed.error
    assert (failed.days, failed.fetched_at) == ({}, None)
    github.answer = None
    good = calendar.github_contributions("torvalds", TODAY)
    github.answer = answer
    stale = calendar.github_contributions("torvalds", TODAY, refresh=True)
    assert words in stale.error
    assert (stale.days, stale.fetched_at) == (good.days, good.fetched_at)
    assert json.loads(calendar._cache_path().read_text())["days"] == good.days, "a failure never replaces the cache"
    if isinstance(answer, httpx.Response) and answer.is_redirect:
        assert {url.host for url in github.requests} == {"github.com"}
