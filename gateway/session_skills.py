"""``session.skills`` / ``session.skills.set``: the skills one chat may use, and its own choices.

The choices are ``agent/chat_skills.py``'s key on the conversation's live tip; the next user message applies
them. A pack is a skill bundle (``agent/skill_bundles.py``): switching it on loads its first skill, the entry
point its author lists first, and makes the others available; every other state applies to all its members.
No agent is built, and neither config.yaml nor another chat's row is written.
"""
import asyncio
import threading
from functools import partial

from agent.chat_skills import AVAILABLE, INHERIT, KEY, OFF, ON, lock_reason, stored_states
from persistence.core.errors import AuthorityRefusal

from gateway.config import Platform
from gateway.session_busy_controls import authorize
from gateway.session_persistence import authority_persistence
from gateway.session_stored_reads import _readable_target

# The store has no compare-and-set for this key and the owner is its only writer: two viewers' changes merge.
_write_lock = threading.Lock()


def handlers(connection):
    return {'session.skills': partial(list_skills, connection), 'session.skills.set': partial(set_skills, connection)}


async def list_skills(connection, ref, params):
    if not params.get('session_id'):  # a composer with no chat yet: what a new one starts from
        if 'session:read' not in connection.actor.capabilities:
            raise AuthorityRefusal('permission_denied')
        return await asyncio.to_thread(_view, None, {}, Platform.LOCAL.value)
    target = _readable_target(connection, ref, params)
    return await asyncio.to_thread(_read, connection.authority, ref.session_id, target)


async def set_skills(connection, ref, params):
    authorize(connection, ref, params, 'session:control')
    packs, skills = params.get('packs') or {}, params.get('skills') or {}
    if not {*packs.values(), *skills.values()} <= {INHERIT, ON, AVAILABLE, OFF}:
        raise AuthorityRefusal('invalid_params', field='state', detail='must be inherit, on, available or off')
    target = _readable_target(connection, ref, params)
    states, view = await asyncio.to_thread(_write, connection.authority, ref.session_id, target, packs, skills)
    live = connection.authority.sessions.get(ref.session_id)
    if live is not None:
        live.event_stream.publish(ref.session_id, {'states': states}, event_type='session.skills.changed')
    return view


def _platform(authority, session_id):
    """The platform whose ``skills.platform_disabled`` list the chat's turns read."""
    live = authority.sessions.get(session_id)
    return live.source.platform.value if live is not None and live.source is not None else Platform.LOCAL.value


def _read(authority, session_id, target):
    store = authority_persistence(authority)
    states = stored_states(store.sessions.get_model_config_value(store.lineage.tip(target), KEY))
    return _view(session_id, states, _platform(authority, session_id))


def _write(authority, session_id, target, packs, skills):
    from agent.skill_bundles import get_bundle
    store, platform = authority_persistence(authority), _platform(authority, session_id)
    known = {row['name']: row for row in _view(None, {}, platform)['skills']}
    changes = {}
    for slug, state in packs.items():
        members = [name for name in (get_bundle(slug) or {}).get('skills', ()) if name in known]
        if not members:
            raise AuthorityRefusal('not_found', field='packs', detail=f'no installed skill in pack {slug}')
        changes |= dict.fromkeys(members, AVAILABLE if state == ON else state)
        if state == ON:
            changes[members[0]] = ON
    for name in skills:
        if name not in known and skills[name] != INHERIT:  # an uninstalled skill's leftover may still be cleared
            raise AuthorityRefusal('not_found', field='skills', detail=f'no installed skill {name}')
    changes |= skills
    managed = {name for name, row in known.items() if row['locked'] == 'managed'}
    for name, state in changes.items():
        if reason := lock_reason(name, state, managed):
            raise AuthorityRefusal('skill_locked', field=name, detail=f'{reason}: this chat cannot set it to {state}')
    with _write_lock:
        states = stored_states(store.sessions.get_model_config_value(store.lineage.tip(target), KEY)) | changes
        states = {name: state for name, state in states.items() if state != INHERIT}
        store.sessions.patch_model_config_at_tip(target, {KEY: states or None})
    return states, _view(session_id, states, platform)


def _view(session_id, states, platform):
    from agent.skill_bundles import list_bundles
    from agent.skill_utils import ESSENTIAL_SKILLS, get_disabled_skill_names, managed_disabled_skill_names
    from hermes_cli.plugins import discover_plugins, get_plugin_manager
    from tools.skills_tool import find_all_skills, skill_matches_platform, sort_skills
    discover_plugins()
    rows = find_all_skills(skip_disabled=True) + [
        row for row in get_plugin_manager().list_plugin_skill_metadata() if skill_matches_platform(row['frontmatter'])]
    disabled, managed = get_disabled_skill_names(platform), managed_disabled_skill_names()
    skills = []
    for row in sort_skills(rows):
        name, state = row['name'], states.get(row['name'], INHERIT)
        locked = 'essential' if name in ESSENTIAL_SKILLS else 'managed' if name in managed else None
        if lock_reason(name, state, managed):
            state = INHERIT  # stored before the administrator's rule: the turn ignores it too
        default = name not in disabled
        skills.append({'name': name, 'description': row['description'] or '', 'category': row.get('category'),
                       'state': state, 'enabled': default if state == INHERIT else state != OFF,
                       'default_enabled': default, 'locked': locked})
    by_name = {row['name']: row for row in skills}
    packs = []
    for bundle in list_bundles():
        members = [name for name in bundle['skills'] if name in by_name]
        packs.append({'slug': bundle['slug'], 'name': bundle['name'], 'description': bundle['description'],
                      'skills': members, 'missing': [name for name in bundle['skills'] if name not in by_name],
                      'state': _pack_state([by_name[name]['state'] for name in members])})
    return {'session_id': session_id, 'skills': skills, 'packs': packs}


def _pack_state(states):
    if states and states[0] == ON and OFF not in states and INHERIT not in states:
        return ON
    return states[0] if len(set(states)) == 1 else 'mixed' if states else INHERIT
