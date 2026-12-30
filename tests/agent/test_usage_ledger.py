"""The usage ledger behind ``usage.report``, and the Copilot plan beside the Claude one."""

from __future__ import annotations

import json
import sqlite3
import time
from datetime import datetime, timedelta

import pytest

from agent import copilot_quota, euro_rate, usage_ledger
from agent.usage_ledger import Scan, model_key, scan_now, usage_rows

NOW = datetime.now().astimezone()


def _stamp(**ago) -> str:
    return (NOW - timedelta(**ago)).isoformat()


def _claude(message: str, output: int, *, model="claude-opus-5-5", at=None, hour=0, **usage) -> dict:
    return {"type": "assistant", "timestamp": at or _stamp(minutes=5), "requestId": f"req-{message}", "cwd": "C:\\work\\shop",
            "message": {"id": message, "model": model, "usage": {
                "input_tokens": 1000, "output_tokens": output, "cache_read_input_tokens": 100_000,
                "cache_creation_input_tokens": 10_000, "cache_creation": {"ephemeral_1h_input_tokens": hour}, **usage}}}


def _copilot(ident: str, nano: float, *, at=None) -> dict:
    return {"type": "session.usage_record", "timestamp": at or _stamp(minutes=5), "data": {"usage": {
        "model": "claude-sonnet-5.5", "inputTokens": 5000, "outputTokens": 70, "cacheReadTokens": 4000,
        "cacheWriteTokens": 900, "isByok": False, "accounting": {"usageId": ident}, "copilotUsage": {"totalNanoAiu": nano}}}}


def _write(path, *entries, mode="w") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open(mode, encoding="utf-8", newline="\n") as log:
        log.writelines(json.dumps(entry, separators=(",", ":")) + "\n" for entry in entries)


@pytest.fixture
def machine(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude"))
    monkeypatch.setenv("COPILOT_HOME", str(tmp_path / "copilot"))
    monkeypatch.setattr(usage_ledger, "_scans", {})
    return tmp_path


def _rows(machine, period="week"):
    scan_now(machine / "home", Scan())
    return usage_rows(period, machine / "home")["rows"]


def test_a_request_counts_once_however_often_it_is_logged(machine):
    # One line per content block, the later one knowing more output; and all of it again in a resumed chat.
    _write(machine / "claude/projects/shop/a.jsonl", _claude("m1", 10), _claude("m1", 400), _claude("m2", 5))
    _write(machine / "claude/projects/shop/b.jsonl", _claude("m1", 400), _claude("m3", 1, model="<synthetic>"))
    [row] = _rows(machine)
    assert (row["requests"], row["output"], row["cache_read"], row["project"]) == (2, 405, 200_000, "shop")
    assert (row["source"], row["model"], row["paid"]) == ("claude-code", "claude-opus-5-5", "plan")


def test_only_what_is_new_is_read_and_deleted_logs_stay_counted(machine):
    log = machine / "claude/projects/shop/a.jsonl"
    _write(log, _claude("m1", 10))
    assert _rows(machine)[0]["requests"] == 1
    _write(log, _claude("m2", 10), mode="a")
    with log.open("a", encoding="utf-8") as cut_off:
        cut_off.write(json.dumps(_claude("m3", 10))[:80])
    scan = Scan()
    scan_now(machine / "home", scan)
    assert scan.done < log.stat().st_size, "read the whole log again"
    log.unlink()
    assert _rows(machine)[0]["requests"] == 2


def test_claude_is_priced_from_the_table_with_the_hour_long_cache_at_twice_the_input(machine):
    _write(machine / "claude/projects/shop/a.jsonl", _claude("m1", 1000, hour=10_000))
    [row] = _rows(machine)
    # Opus 5.5: $4 in, $20 out, $0.20 cache read, all per million; an hour-long cache write is 2 x $4.
    assert row["usd"] == pytest.approx((1000 * 4 + 1000 * 20 + 100_000 * 0.2 + 10_000 * 8) / 1e6)


def test_copilot_states_its_own_price_and_its_input_includes_the_cache(machine):
    start = {"type": "session.start", "data": {"context": {"cwd": "C:\\work\\relay"}}}
    _write(machine / "copilot/session-state/s1/events.jsonl", start, _copilot("u1", 250e9), _copilot("u1", 250e9))
    [row] = _rows(machine)
    assert (row["model"], row["input"], row["cache_read"], row["cache_write"]) == ("claude-sonnet-5-5", 100, 4000, 900)
    assert (row["usd"], row["project"], row["requests"]) == (pytest.approx(2.5), "relay", 1), "250 credits at $0.01"


def test_hermes_books_only_what_a_chat_added(machine):
    store = sqlite3.connect(machine / "home/state.db")
    store.executescript(
        "CREATE TABLE sessions (id TEXT, git_repo_root TEXT, cwd TEXT);"
        "CREATE TABLE session_model_usage (session_id TEXT, model TEXT, billing_provider TEXT, billing_base_url TEXT,"
        " billing_mode TEXT, task TEXT, api_call_count INT, input_tokens INT, output_tokens INT, cache_read_tokens INT,"
        " cache_write_tokens INT, estimated_cost_usd REAL, actual_cost_usd REAL, last_seen REAL);"
        "INSERT INTO sessions VALUES ('c', NULL, '/work/app');")
    add = "INSERT INTO session_model_usage VALUES ('c', ?, ?, ?, '', '', ?, ?, ?, 0, 0, ?, 0, ?)"
    store.execute(add, ("gpt-5.6-sol", "azure", "https://x.azure.com", 2, 100, 10, 1.5, time.time() - 90))
    store.execute(add, ("muse", "custom", "http://127.0.0.1:8000/v1", 4, 100, 10, 0, time.time()))
    store.execute(add, ("copilot-acp", "copilot-acp", "acp://copilot", 4, 100, 10, 9, time.time()))
    store.commit()
    _rows(machine)
    store.execute("UPDATE session_model_usage SET api_call_count = 5, input_tokens = 160, estimated_cost_usd = 2.0 "
                  "WHERE model = 'gpt-5.6-sol'")
    store.commit()
    store.close()
    found = {row["model"]: row for row in _rows(machine)}
    assert set(found) == {"gpt-5.6-sol", "muse"}, "Copilot's own log already has its requests"
    paid = found["gpt-5.6-sol"]
    assert (paid["paid"], paid["requests"], paid["input"], paid["usd"], paid["project"]) == ("key", 5, 160, pytest.approx(2.0), "app")
    assert (found["muse"]["paid"], found["muse"]["usd"]) == ("local", 0)


def test_the_background_scan_may_read_the_login_of_the_profile_it_works_for(machine, monkeypatch):
    from agent import models_dev, secret_scope
    seen = []
    monkeypatch.setattr(models_dev, "fetch_models_dev", lambda: None)
    monkeypatch.setattr(usage_ledger, "scan_now", lambda *_: seen.append(secret_scope.get_secret("ANTHROPIC_TOKEN")))
    active = secret_scope.set_multiplex_context(True)
    scope = secret_scope.set_secret_scope({"ANTHROPIC_TOKEN": "of-this-profile"}, profile_home=str(machine / "home"))
    try:
        usage_ledger.start_scan(machine / "home").thread.join(10)
    finally:
        secret_scope.reset_secret_scope(scope)
        secret_scope.reset_multiplex_context(active)
    assert seen == ["of-this-profile"]


def test_periods_are_hours_of_a_day_and_whole_days_otherwise(machine):
    _write(machine / "claude/projects/shop/a.jsonl", _claude("now", 1), _claude("old", 1, at=_stamp(days=20)))
    assert [len(row["at"]) for row in _rows(machine, "day")] == [13]
    assert len(_rows(machine, "week")) == 1 and len(_rows(machine, "month")) == 2
    assert usage_rows("year", machine / "home")["first"] == pytest.approx((NOW - timedelta(days=20)).timestamp(), abs=1)


def test_a_chat_belongs_to_the_folder_it_was_started_in(machine):
    deep = {**_claude("m1", 1), "cwd": "C:\\work\\my shop\\assets\\art"}
    _write(machine / "claude/projects/C--work-my-shop/chat/subagents/agent-1.jsonl", deep)
    assert _rows(machine)[0]["project"] == "my shop"


def test_one_name_per_model():
    assert [model_key(name) for name in ("claude-sonnet-5.5", "claude-opus-5-6[1m]", "anthropic/claude-haiku-4-5-20251001", "GPT-6.1-sol")] \
        == ["claude-sonnet-5-5", "claude-opus-5-6", "claude-haiku-4-5", "gpt-6.1-sol"]


def _plan(**changes) -> dict:
    return {"result": {"quotaSnapshots": {"premium_interactions": {
        "isUnlimitedEntitlement": False, "entitlementRequests": 1_000_000, "usedRequests": 67_000, "overage": 0,
        "overageAllowedWithExhaustedQuota": True, "remainingPercentage": 93.3, "tokenBasedBilling": True,
        "resetDate": "2027-01-01T00:00:00.000Z", **changes}}}}


def test_the_copilot_plan():
    plan = copilot_quota.parse_quota(_plan(), 5.0)
    assert (plan.used, plan.used_percent, plan.unit, plan.as_of) == (67_000, 6.7, "credits", 5.0)
    assert copilot_quota.parse_quota(_plan(isUnlimitedEntitlement=True), 5.0) is None
    over = copilot_quota.parse_quota(_plan(usedRequests=1_000_000, overage=50_000, remainingPercentage=0), 5.0)
    assert over.used_percent == 105.0, "past the allowance it still says how far"


def test_the_copilot_cli_is_asked_at_most_every_two_minutes_and_a_failure_keeps_the_last_answer(monkeypatch):
    asked = []
    monkeypatch.setattr(copilot_quota, "_last", None)
    monkeypatch.setattr(copilot_quota, "_tried", None)
    monkeypatch.setattr(copilot_quota, "_command", lambda: "copilot")
    monkeypatch.setattr(copilot_quota, "_ask", lambda command: asked.append(command) or _plan())
    first = copilot_quota.copilot_quota()
    assert copilot_quota.copilot_quota() is first and len(asked) == 1

    def broken(command):
        raise EOFError("gone")

    monkeypatch.setattr(copilot_quota, "_ask", broken)
    monkeypatch.setattr(copilot_quota, "_tried", time.monotonic() - 500)
    assert copilot_quota.copilot_quota() is first


def test_the_euro_rate():
    page = "<Cube time='2026-12-24'><Cube currency='USD' rate='1.0695'/><Cube currency='JPY' rate='160'/></Cube>"
    assert euro_rate.parse_rate(page) == {"eur_per_usd": pytest.approx(0.93502, abs=1e-5), "date": "2026-12-24"}
    assert euro_rate.parse_rate("<html>closed</html>") is None
