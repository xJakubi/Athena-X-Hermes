"""Claude Code chats as the desktop importer copies them: real log shapes, a real profile store."""

import json

import pytest

from hermes_cli import foreign_claude
from session_rules.turns import is_compaction_summary_message


def entry(role, content, at=0, **extra):
    return {"type": role, "timestamp": f"2026-11-03T10:00:{at:02d}.000Z", "entrypoint": "claude-desktop",
            "isSidechain": False, "message": {"role": role, "content": content}, **extra}


def tool(name):
    return {"type": "tool_use", "name": name, "input": {}}


def write(path, *entries):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(map(json.dumps, entries)), encoding="utf-8")
    return path


@pytest.fixture
def store(tmp_path):
    from persistence_assembly import open_persistence, profile_scope
    with open_persistence(profile_scope(home=tmp_path / ".hermes")) as persistence:
        yield persistence


@pytest.fixture
def projects(tmp_path):
    return tmp_path / "projects" / "game"


def rows(path):
    return [message.row() for message in foreign_claude.read_chat(path).messages]


def test_typed_text_survives_the_notes_claude_code_puts_beside_it(projects):
    log = write(projects / "a.jsonl",
                entry("user", [{"type": "text", "text": "<system-reminder>\nNo folder.\n</system-reminder>"},
                               {"type": "text", "text": "Fix the save bug"}, {"type": "image", "source": {}}]),
                entry("user", "<task-notification><task-id>x</task-id></task-notification>", 1),
                entry("user", "meta", 1, isMeta=True), entry("user", "inner", 1, isSidechain=True),
                entry("assistant", [{"type": "thinking", "thinking": "hm"}, {"type": "text", "text": "Looking."}], 2),
                entry("assistant", [tool("Read"), tool("Bash"), tool("Read")], 3),
                entry("user", [{"type": "tool_result", "content": "secret output"}], 4),
                entry("assistant", "Fixed.", 5),
                entry("user", "<pasted_content id=\"1\">\nlog line\n</pasted_content>", 6))
    assert [(row["role"], row["content"]) for row in rows(log)] == [
        ("user", "Fix the save bug\n\n[image]"),
        ("assistant", "Looking.\n\n[ran 3 tools: Read ×2, Bash]\n\nFixed."),
        ("user", "log line")]
    assert rows(log)[1]["timestamp"] == pytest.approx(rows(log)[0]["timestamp"] + 2)


def test_only_what_follows_the_last_compaction_goes_to_a_model(projects):
    log = write(projects / "a.jsonl", entry("user", "one"), entry("assistant", "two", 1),
                entry("user", "Summary A", 2, isCompactSummary=True), entry("assistant", "three", 3),
                entry("user", "Summary B", 4, isCompactSummary=True), entry("user", "four", 5),
                entry("assistant", "five", 6))
    messages = rows(log)
    old, live = [[m for m in messages if ("active" in m) is gone] for gone in (True, False)]
    assert [m["content"] for m in old] == ["one", "two", "three"]
    assert all((m["active"], m["compacted"]) == (0, 1) for m in old)
    assert is_compaction_summary_message(live[0]) and live[0]["content"].endswith("Summary B")
    assert [m["role"] for m in live] == ["user", "assistant", "user", "assistant"]
    assert [m["content"] for m in live[2:]] == ["four", "five"]


def test_import_keeps_names_dates_and_links_and_repeats_add_only_what_is_new(projects, store):
    starter = write(projects / "main-1.jsonl", {"type": "custom-title", "customTitle": "Main"}, entry("user", "hi"),
                    entry("assistant", "hello", 1))
    started = write(projects / "side-2.jsonl", {"type": "custom-title", "customTitle": "Main"},
                    {"type": "derived-from", "sessions": [
                        {"type": "claude_code_session", "id": "side-2", "via": "resume"},
                        {"type": "claude_code_session", "id": "main-1", "via": "launch"}]},
                    entry("user", "part two"), entry("assistant", "ok", 1))

    def run(name, folder="subagents"):
        log = write(projects / "main-1" / folder / f"agent-{name}.jsonl",
                    entry("user", "Look around", isSidechain=True), entry("assistant", "Done", 1, isSidechain=True))
        log.with_suffix(".meta.json").write_text(json.dumps({"description": "Audit"}), encoding="utf-8")

    run("a")
    run("b", "subagents/workflows/wf_1")
    first = foreign_claude.import_chat(starter, store)
    assert first == foreign_claude.Imported("claude-main-1", False, 2)
    side = store.sessions.get(foreign_claude.import_chat(started, store).session_id)
    main = store.sessions.get("claude-main-1")
    assert (main.title, main.source, main.message_count) == ("Main", "claude-code", 2)
    assert main.started_at == pytest.approx(foreign_claude.read_chat(starter).started_at)
    assert (side.title, side.branched_from, side.parent_session_id) == ("Main #2", "claude-main-1", "claude-main-1")

    from hermes_cli.foreign_sessions_browser import list_subchats
    assert sorted(row["title"] for row in list_subchats("claude-main-1", store)) == ["Audit", "Audit #2"]
    assert list_subchats("claude-side-2", store) == []

    run("c")
    assert foreign_claude.import_chat(starter, store) == foreign_claude.Imported("claude-main-1", True, 1)
    assert len(list_subchats("claude-main-1", store)) == 3


def test_a_chat_without_messages_is_refused(projects, store):
    log = write(projects / "a.jsonl", {"type": "custom-title", "customTitle": "Empty"})
    with pytest.raises(ValueError, match="no readable"):
        foreign_claude.import_chat(log, store)
    assert store.sessions.count_sessions() == 0


def test_the_app_may_ask_for_subchats():
    from tui_gateway.ws_legacy_fallback import _SESSION_FALLBACK_ALLOWED
    assert "session.subchats" in _SESSION_FALLBACK_ALLOWED
