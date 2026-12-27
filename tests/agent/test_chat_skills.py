"""A chat's own skill selection, through a real AIAgent, a real store and a recording fake provider.

The selection lives on the session row, so every case writes it the way ``chat_skills.set`` does and
then looks at what reached the model: the system prompt, the user message and the skill tools' answers.
"""
from __future__ import annotations

import os
from pathlib import Path

import pytest

from agent.chat_skills import KEY
from persistence_assembly import open_persistence, profile_scope
from tests.agent.test_prompt_cache_prefix_contract import _prefix_breaks
from tests.e2e.core.history._helpers import NO_BACKGROUND_REVIEW, OFFLINE_CONFIG
from tests.fakes.fake_llm_provider import FakeLLMServer, Text, ToolCall, write_hermes_home
from tests.fixtures.storage_read import conversation
from tests.fixtures.storage_seed import seed_session

NAMES = ("alpha", "beta", "hermes-agent")


def _body(name):
    return f"BODY-OF-{name}"


@pytest.fixture
def chats():
    """``(server, store, run)``: *run* sends one message to a chat with a fresh agent, as a gateway turn
    (or a restart) does, from the stored transcript."""
    from run_agent import AIAgent

    home = Path(os.environ["HERMES_HOME"])
    for name in NAMES:
        skill = home / "skills" / "demo" / name / "SKILL.md"
        skill.parent.mkdir(parents=True)
        skill.write_text(f"---\nname: {name}\ndescription: The {name} skill.\n---\n{_body(name)}\n", encoding="utf-8")
    with FakeLLMServer([]) as srv, open_persistence(profile_scope(home=home)) as store:
        route = (f"custom_providers:\n  - name: cacherelay\n    base_url: {srv.base_url}\n    api_key: sk-fake-e2e\n"
                 "    models:\n      fake-model:\n        prompt_caching: true\n")
        quiet = NO_BACKGROUND_REVIEW.replace("skills:\n", "skills:\n  disabled: [beta]\n")
        write_hermes_home(home, srv.base_url, extra_config=OFFLINE_CONFIG + quiet + route)

        def run(session_id, text, *, calls=()):
            srv.push(*calls, Text("done"))
            before = len(srv.main_requests())
            agent = AIAgent(provider="custom:cacherelay", base_url=srv.base_url, api_key="sk-fake-e2e",
                            model="fake-model", persistence=store, session_id=session_id, quiet_mode=True,
                            platform="cli")
            history = conversation(store, session_id) if store.sessions.get(session_id) else []
            agent.run_conversation(text, conversation_history=history, task_id=session_id)
            agent.close()
            return srv.main_requests()[before:]

        yield srv, store, run


def _select(store, session_id, selection):
    if store.sessions.get(session_id) is None:
        seed_session(store, session_id, "cli")
    store.sessions.patch_model_config_at_tip(session_id, {KEY: selection})


def _text(content):
    return content if isinstance(content, str) else "".join(part["text"] for part in content)


def _system(request):
    return _text(request["messages"][0]["content"])


def _last(request, role):
    return _text(next(m for m in reversed(request["messages"]) if m["role"] == role)["content"])


def _view(name):
    return ToolCall("skill_view", {"name": name})


def test_a_new_chat_starts_with_its_own_selection_and_no_other_chat_sees_it(chats):
    _srv, store, run = chats
    config = Path(os.environ["HERMES_HOME"], "config.yaml").read_bytes()
    _select(store, "mine", {"alpha": "off", "beta": "on"})

    first, listed, viewed = run("mine", "hello", calls=[ToolCall("skills_list", {}), _view("alpha")])
    assert "- alpha:" not in _system(first) and "- beta:" in _system(first)
    assert _body("beta") in _last(first, "user") and "alpha" not in _last(first, "user")
    assert '"beta"' in _last(listed, "tool") and '"alpha"' not in _last(listed, "tool")
    assert "is disabled" in _last(viewed, "tool") and _body("alpha") not in _last(viewed, "tool")
    # The transcript keeps what the user typed; the skill text is only on the model's copy.
    assert [m["content"] for m in conversation(store, "mine") if m["role"] == "user"] == ["hello"]

    other, viewed = run("other", "hello", calls=[_view("alpha")])
    assert "- alpha:" in _system(other) and "- beta:" not in _system(other)
    assert _last(other, "user") == "hello" and _body("alpha") in _last(viewed, "tool")
    assert Path(os.environ["HERMES_HOME"], "config.yaml").read_bytes() == config


def test_a_running_chat_follows_a_toggle_from_the_next_message_with_the_same_system_prompt(chats):
    _srv, store, run = chats
    requests = run("s", "one")
    stored = store.sessions.get("s").system_prompt
    _select(store, "s", {"alpha": "off", "beta": "on"})

    second = run("s", "two", calls=[_view("alpha")])
    told = _last(second[0], "user")
    assert told.startswith("two\n\n") and _body("beta") in told
    assert "No longer available: alpha" in told and "- beta: The beta skill." in told
    assert "is disabled" in _last(second[1], "tool")
    # Told once: neither the next turn nor one after a restart repeats it.
    third = run("s", "three")
    assert _last(third[0], "user") == "three"

    _select(store, "s", {})
    fourth = run("s", "four", calls=[_view("alpha")])
    told = _last(fourth[0], "user")
    assert "accurate again" in told and "in this chat: []" in told and _body("beta") not in told
    assert _body("alpha") in _last(fourth[1], "tool")

    requests += second + third + fourth
    assert len({_system(r) for r in requests}) == 1
    assert store.sessions.get("s").system_prompt == stored
    assert not _prefix_breaks(requests), _prefix_breaks(requests)


def test_available_offers_a_disabled_skill_without_loading_it(chats):
    _srv, store, run = chats
    _select(store, "s", {"beta": "available"})
    first, viewed = run("s", "hello", calls=[_view("beta")])
    assert "- beta:" in _system(first) and _last(first, "user") == "hello"
    assert _body("beta") in _last(viewed, "tool")


def test_an_essential_skill_stays_on_whatever_the_row_says(chats):
    _srv, store, run = chats
    _select(store, "s", {"hermes-agent": "off"})
    first, viewed = run("s", "hello", calls=[_view("hermes-agent")])
    assert "- hermes-agent:" in _system(first) and _body("hermes-agent") in _last(viewed, "tool")


def test_a_chat_cannot_turn_on_what_the_administrator_disabled(chats, tmp_path, monkeypatch):
    from hermes_cli.managed_scope import invalidate_managed_cache
    managed = tmp_path / "managed"
    managed.mkdir()
    (managed / "config.yaml").write_text("skills:\n  disabled: [beta]\n", encoding="utf-8")
    monkeypatch.setenv("HERMES_MANAGED_DIR", str(managed))
    invalidate_managed_cache()
    _srv, store, run = chats
    _select(store, "s", {"beta": "on"})
    first, viewed = run("s", "hello", calls=[_view("beta")])
    assert "- beta:" not in _system(first) and _last(first, "user") == "hello"
    assert "is disabled" in _last(viewed, "tool")


def test_a_loaded_skill_is_sent_again_only_when_compaction_dropped_its_text(chats):
    from types import SimpleNamespace

    from agent.chat_skills import chat_skills_scope, stage_chat_skills_note
    _srv, store, _run = chats
    _select(store, "s", {"alpha": "on", "beta": "on"})
    agent = SimpleNamespace(persistence=store, _session_db=store, session_id="s", platform="cli")

    def staged(*transcript):
        agent._chat_skills_note = ""
        with chat_skills_scope(agent):
            stage_chat_skills_note(agent, [{"role": "user", "content": "hi", "api_content": text} for text in transcript])
        return agent._chat_skills_note

    both = staged()
    assert _body("alpha") in both and _body("beta") in both
    assert staged(f"hi\n\n{both}") == ""
    # The note that carried alpha's text is gone, the newer one that loaded beta survived.
    beta_only = both.replace('for: ["alpha", "beta"]', 'for: ["beta"]')
    again = staged(f"hi\n\n{beta_only}")
    assert _body("alpha") in again and _body("beta") not in again


def test_a_skill_with_thousands_of_files_does_not_flood_the_note(chats):
    _srv, store, run = chats
    folder = Path(os.environ["HERMES_HOME"], "skills", "demo", "alpha", "references")
    folder.mkdir()
    for n in range(200):
        (folder / f"ref-{n:03}.md").write_text("x", encoding="utf-8")
    _select(store, "s", {"alpha": "on"})
    told = _last(run("s", "hello")[0], "user")
    assert _body("alpha") in told and 0 < told.count("- references/ref-") <= 50


def test_a_subagent_keeps_its_parents_selection_and_a_foreign_chat_does_not(chats):
    from types import SimpleNamespace

    from agent.chat_skills import chat_skills_scope
    from agent.skill_utils import get_disabled_skill_names
    _srv, store, _run = chats
    _select(store, "s", {"alpha": "off"})
    seed_session(store, "other", "cli")

    def agent(session_id, platform):
        return SimpleNamespace(persistence=store, _session_db=store, session_id=session_id, platform=platform)

    with chat_skills_scope(agent("s", "cli")):
        with chat_skills_scope(agent("child", "subagent")):
            assert get_disabled_skill_names() == {"alpha", "beta"}
        with chat_skills_scope(agent("other", "cli")):
            assert get_disabled_skill_names() == {"beta"}
        assert get_disabled_skill_names() == {"alpha", "beta"}
    assert get_disabled_skill_names() == {"beta"}
