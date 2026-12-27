"""``profile_card.*`` and ``activity.calendar``: the Profile page. ``usage.plan_limits`` and ``usage.report``: the
gauges beside the clock and the page behind them.

The card is ``agent/profile_card.py`` and the calendar ``agent/activity_calendar.py``; these handlers bind the profile
and translate errors. Bodies are rebound onto server.py's globals (method_ctx.bind_module) and reference them bare.
"""

from __future__ import annotations

from .method_ctx import HandlerRegistry, bind_module

_registry = HandlerRegistry()
method = _registry.method
_profile_scoped = _registry.profile_scoped


def _card_answer(rid, card_call) -> dict:
    """``{card}`` from *card_call*, or the refusal it raised."""
    from agent.profile_card import CardError
    try:
        return _ok(rid, {"card": card_call().as_dict()})  # ty: ignore[unresolved-reference]  # server binding
    except CardError as exc:
        return _err(rid, 4074, str(exc), {"field": exc.field})  # ty: ignore[unresolved-reference]  # server binding
    except OSError as exc:
        return _err(rid, 5074, f"The profile card's file could not be opened: {exc.strerror or exc}")  # ty: ignore[unresolved-reference]  # server binding


@method("profile_card.get")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from agent.profile_card import load_card
    return _card_answer(rid, load_card)


@method("profile_card.set")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from agent.profile_card import save_card
    return _card_answer(rid, lambda: save_card(params.get("card")))


@method("activity.calendar")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from pydantic import ValidationError

    from agent.activity_calendar import build_calendar, calendar_dates, github_contributions, messages_sent
    from agent.profile_card import load_card
    from persistence_assembly import open_long_read
    from tui_gateway.contracts.profile_page import ActivityCalendarParams
    try:
        request = ActivityCalendarParams.model_validate(params)
    except ValidationError as exc:
        problem = exc.errors(include_input=False)[0]
        field = str(problem["loc"][0])
        return _err(rid, 4074, f"{field}: {problem['msg']}", {"field": field})  # ty: ignore[unresolved-reference]  # server binding
    dates = calendar_dates(request.days)
    with _profile_db(params) as db, _persistence_for(db) as persistence:  # ty: ignore[unresolved-reference]  # server binding
        if persistence is None:
            return _db_unavailable_error(rid, code=5074)  # ty: ignore[unresolved-reference]  # server binding
        with open_long_read(persistence) as reader:
            sent = messages_sent(reader.usage_analytics, dates[0])
    # The store is closed by now: GitHub may take seconds.
    try:
        login = load_card().github
    except OSError as exc:
        return _err(rid, 5074, f"The profile card's file could not be opened: {exc.strerror or exc}")  # ty: ignore[unresolved-reference]  # server binding
    github = github_contributions(login, dates[-1], refresh=request.refresh)
    return _ok(rid, build_calendar(dates, sent, login, github))  # ty: ignore[unresolved-reference]  # server binding


@method("usage.plan_limits")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from dataclasses import asdict

    from agent.account_usage_cache import cached_account_usage, refresh_account_usage_async, snapshot_is_stale
    from agent.copilot_quota import copilot_quota, is_stale
    from hermes_cli.model_picker_usage import wire_usage_windows
    # Runs on the pool, so the first answer can wait for the numbers. The caches pace the reads themselves.
    copilot = copilot_quota()
    for thread in refresh_account_usage_async(["anthropic"]):
        thread.join(20)
    snapshot = cached_account_usage("anthropic")
    return _ok(rid, {  # ty: ignore[unresolved-reference]  # server binding
        "windows": wire_usage_windows(snapshot), "as_of": snapshot.fetched_at.timestamp() if snapshot else None,
        "stale": snapshot is not None and snapshot_is_stale(snapshot),
        "copilot": {**asdict(copilot), "stale": is_stale(copilot)} if copilot else None})


@method("usage.report")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from agent.euro_rate import euro_rate
    from agent.usage_ledger import start_scan, usage_rows
    scan = start_scan()
    # Usually only a few new lines wait, and then the first answer is already complete.
    scan.thread.join(0.4)
    reading = scan.progress
    rate = euro_rate() or {}
    return _ok(rid, {  # ty: ignore[unresolved-reference]  # server binding
        **usage_rows(params.get("period") or "month"), "reading": reading,
        "eur_per_usd": rate.get("eur_per_usd"), "eur_date": rate.get("date")})


def register(server) -> None:
    bind_module(globals(), server, skip=("_",))
    # Disk, a store-wide read and up to three requests to GitHub: never on the socket's read loop.
    server._LONG_HANDLERS = server._LONG_HANDLERS | _registry.names()
