"""``session.skills`` / ``session.skills.set`` over the real dispatch: one chat's choices, stored on its own row."""
import os
from pathlib import Path

import pytest

from persistence.conversation.lineage import CompressionChild
from persistence.conversation.messages import NewMessage
from tests.gateway.test_session_mutation_model_busy import _owner


@pytest.fixture
def wire(tmp_path, monkeypatch):
    home = Path(os.environ['HERMES_HOME'])
    for name in ('alpha', 'beta', 'gamma', 'hermes-agent'):
        skill = home / 'skills' / 'demo' / name / 'SKILL.md'
        skill.parent.mkdir(parents=True)
        skill.write_text(f'---\nname: {name}\ndescription: The {name} skill.\n---\nbody\n', encoding='utf-8')
    (home / 'skill-bundles').mkdir()
    (home / 'skill-bundles' / 'duo.yaml').write_text(
        'name: Duo\ndescription: Two.\nskills: [beta, gamma, not-installed]\n', encoding='utf-8')
    (home / 'config.yaml').write_text('skills:\n  disabled: [beta]\n', encoding='utf-8')

    async def handle(event):
        return 'ok'
    store, db, authority, owner, ref = _owner(tmp_path, monkeypatch, handle)

    async def call(method, **params):
        reply = await owner.dispatch({'id': 1, 'method': method, 'params': params})
        return reply.get('result') or reply['error']['data']
    yield store, db, authority, owner, ref, call
    store.close_all_db_handles()


def _states(view):
    return {row['name']: (row['state'], row['enabled']) for row in view['skills']}


@pytest.mark.asyncio
async def test_a_choice_is_stored_on_that_chat_only_announced_and_survives_a_restart(wire, tmp_path):
    from gateway.session_local import create_local_session
    _store, _db, authority, owner, ref, call = wire
    config = Path(os.environ['HERMES_HOME'], 'config.yaml').read_bytes()
    other = create_local_session(authority, owner.actor, dict(request_id='o', source='gui', cwd=str(tmp_path),
                                                              model='frozen', toolsets=[]))
    published, stream = [], authority.sessions[ref.session_id].event_stream
    publish = stream.publish
    stream.publish = lambda sid, payload, **kw: (published.append((sid, kw.get('event_type'), payload)),
                                                 publish(sid, payload, **kw))[1]
    default = {'alpha': ('inherit', True), 'beta': ('inherit', False), 'gamma': ('inherit', True),
               'hermes-agent': ('inherit', True)}
    try:
        assert _states(await call('session.skills')) == default  # no chat yet
        await call('session.skills.set', session_id=ref.session_id, skills={'alpha': 'off'})
        view = await call('session.skills.set', session_id=ref.session_id, skills={'beta': 'on', 'gamma': 'available'})
        mine = default | {'alpha': ('off', False), 'beta': ('on', True), 'gamma': ('available', True)}
        assert _states(view) == mine
        assert published[-1] == (ref.session_id, 'session.skills.changed',
                                 {'states': {'alpha': 'off', 'beta': 'on', 'gamma': 'available'}})
        assert _states(await call('session.skills', session_id=other.session_id)) == default
        del authority.sessions[ref.session_id]  # as a restart leaves it
        assert _states(await call('session.skills', session_id=ref.session_id)) == mine

        cleared = await call('session.skills.set', session_id=ref.session_id,
                             skills=dict.fromkeys(('alpha', 'beta', 'gamma'), 'inherit'))
        assert _states(cleared) == default
        assert Path(os.environ['HERMES_HOME'], 'config.yaml').read_bytes() == config
    finally:
        await owner.close()


@pytest.mark.asyncio
async def test_a_pack_is_one_switch(wire):
    _store, _db, _authority, owner, ref, call = wire

    async def flip(**params):
        view = await call('session.skills.set', session_id=ref.session_id, **params)
        [pack] = view['packs']
        assert (pack['slug'], pack['skills'], pack['missing']) == ('duo', ['beta', 'gamma'], ['not-installed'])
        states = _states(view)
        return pack['state'], states['beta'][0], states['gamma'][0], states['alpha'][0]
    try:
        assert await flip(packs={'duo': 'on'}) == ('on', 'on', 'available', 'inherit')
        assert await flip(skills={'gamma': 'off'}) == ('mixed', 'on', 'off', 'inherit')
        assert await flip(packs={'duo': 'off'}) == ('off', 'off', 'off', 'inherit')
        assert await flip(packs={'duo': 'inherit'}) == ('inherit', 'inherit', 'inherit', 'inherit')
    finally:
        await owner.close()


@pytest.mark.asyncio
@pytest.mark.parametrize('params, refusal', [
    ({'skills': {'alpha': 'off', 'hermes-agent': 'off'}}, ('skill_locked', 'hermes-agent')),
    ({'skills': {'alpha': 'off', 'nope': 'on'}}, ('not_found', 'skills')),
    ({'skills': {'alpha': 'off'}, 'packs': {'nope': 'on'}}, ('not_found', 'packs')),
    ({'skills': {'alpha': 'sometimes'}}, ('invalid_params', 'state')),
])
async def test_a_refused_change_stores_nothing(wire, params, refusal):
    _store, _db, _authority, owner, ref, call = wire
    try:
        error = await call('session.skills.set', session_id=ref.session_id, **params)
        assert (error['reason'], error['field']) == refusal
        assert _states(await call('session.skills', session_id=ref.session_id))['alpha'] == ('inherit', True)
    finally:
        await owner.close()


@pytest.mark.asyncio
async def test_a_skill_the_administrator_disabled_cannot_be_turned_on(wire, tmp_path, monkeypatch):
    from hermes_cli.managed_scope import invalidate_managed_cache
    (tmp_path / 'managed').mkdir()
    (tmp_path / 'managed' / 'config.yaml').write_text('skills:\n  disabled: [beta]\n', encoding='utf-8')
    monkeypatch.setenv('HERMES_MANAGED_DIR', str(tmp_path / 'managed'))
    invalidate_managed_cache()
    _store, _db, _authority, owner, ref, call = wire
    try:
        error = await call('session.skills.set', session_id=ref.session_id, skills={'beta': 'on'})
        assert (error['reason'], error['field']) == ('skill_locked', 'beta')
        view = await call('session.skills', session_id=ref.session_id)
        assert {row['name']: row['locked'] for row in view['skills']} == {
            'alpha': None, 'beta': 'managed', 'gamma': None, 'hermes-agent': 'essential'}
    finally:
        await owner.close()


def test_a_compression_rotation_keeps_the_choices(tmp_path):
    from persistence.conversation.sessions import NewSession
    from persistence_assembly import open_persistence, profile_scope
    db = open_persistence(profile_scope(home=tmp_path / 'hermes'))
    try:
        db.sessions.create(NewSession('root', 'cli'))
        db.sessions.patch_model_config('root', {'chat_skills': {'alpha': 'off'}})
        db.lineage.publish_compression_child('root', CompressionChild('tip', 'cli'),
                                             [NewMessage('user', 'summary', timestamp=1.0)],
                                             require_compression_lease=False)
        assert db.sessions.get_model_config_value('tip', 'chat_skills') == {'alpha': 'off'}
        db.sessions.patch_model_config_at_tip('root', {'chat_skills': {'alpha': 'on'}})
        assert db.sessions.get_model_config_value('tip', 'chat_skills') == {'alpha': 'on'}
        assert db.sessions.get_model_config_value('root', 'chat_skills') == {'alpha': 'off'}
    finally:
        db.close()
