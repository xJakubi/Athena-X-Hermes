import type { SessionSkillsResult, SessionSkillState } from '@hermes/shared'
import { atom } from 'nanostores'

import { $gateway } from './gateway'

export type SkillChoices = Record<string, SessionSkillState>

export interface SkillChanges {
  packs?: SkillChoices
  skills?: SkillChoices
}

const NONE: Required<SkillChanges> = { packs: {}, skills: {} }

/** What was picked in a chat that has no session yet: it goes with the chat when the first message makes one. */
export const $draftSkills = atom<Required<SkillChanges>>(NONE)

/** A chat's skills and packs, or with no chat yet, what a new one starts from. */
export async function fetchChatSkills(sessionId: null | string): Promise<null | SessionSkillsResult> {
  const gateway = $gateway.get()

  return gateway
    ? gateway.request<SessionSkillsResult>('session.skills', sessionId ? { session_id: sessionId } : {})
    : null
}

/** Change this chat only. It counts from the next message. */
export async function setChatSkills(sessionId: string, changes: SkillChanges): Promise<SessionSkillsResult> {
  const gateway = $gateway.get()

  if (!gateway) {
    throw new Error('Hermes is not connected.')
  }

  return gateway.request<SessionSkillsResult>('session.skills.set', { session_id: sessionId, ...changes })
}

export function setDraftSkills({ packs = {}, skills = {} }: SkillChanges): void {
  const draft = $draftSkills.get()

  $draftSkills.set({ packs: { ...draft.packs, ...packs }, skills: { ...draft.skills, ...skills } })
}

/** Hand the draft's picks to the session its first message just made, before that message is sent. */
export async function claimDraftSkills(
  sessionId: string,
  request: (params: object) => Promise<unknown>
): Promise<void> {
  const draft = $draftSkills.get()

  $draftSkills.set(NONE)

  if (Object.keys(draft.packs).length || Object.keys(draft.skills).length) {
    await request({ session_id: sessionId, ...draft })
  }
}

/** The list as it will be once `changes` are saved, so a switch answers the press. */
export function withChanges(view: SessionSkillsResult, changes: Required<SkillChanges>): SessionSkillsResult {
  const states: SkillChoices = {}

  // As the server does: packs first, single skills over them. `on` loads a pack's first skill only.
  for (const pack of view.packs) {
    const state = changes.packs[pack.slug]

    if (state) {
      pack.skills.forEach((name, index) => (states[name] = state === 'on' && index > 0 ? 'available' : state))
    }
  }

  Object.assign(states, changes.skills)

  return {
    ...view,
    packs: view.packs.map(pack => ({ ...pack, state: changes.packs[pack.slug] ?? pack.state })),
    skills: view.skills.map(skill => {
      const state = states[skill.name] ?? skill.state

      return { ...skill, enabled: state === 'inherit' ? skill.default_enabled : state !== 'off', state }
    })
  }
}
