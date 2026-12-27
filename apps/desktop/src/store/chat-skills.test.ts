import type { SessionSkillsResult } from '@hermes/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { $draftSkills, claimDraftSkills, setDraftSkills, withChanges } from './chat-skills'

const skill = (name: string, default_enabled: boolean) => ({
  default_enabled,
  description: '',
  enabled: default_enabled,
  name,
  state: 'inherit' as const
})

const view: SessionSkillsResult = {
  packs: [{ description: '', missing: [], name: 'Taste', skills: ['design', 'copy'], slug: 'taste', state: 'inherit' }],
  skills: [skill('design', false), skill('copy', false), skill('maps', true)]
}

const enabled = (result: SessionSkillsResult) => result.skills.filter(item => item.enabled).map(item => item.name)

afterEach(() => $draftSkills.set({ packs: {}, skills: {} }))

describe('chat skills', () => {
  it('shows a pack as the server will save it: the first skill on, the rest available', () => {
    const on = withChanges(view, { packs: { taste: 'on' }, skills: {} })

    expect(on.packs[0]!.state).toBe('on')
    expect(on.skills.map(item => item.state)).toEqual(['on', 'available', 'inherit'])
    expect(enabled(on)).toEqual(['design', 'copy', 'maps'])
  })

  it('lets a single skill override its pack', () => {
    expect(enabled(withChanges(view, { packs: { taste: 'on' }, skills: { copy: 'off' } }))).toEqual(['design', 'maps'])
  })

  it('gives a new chat the picks made before its first message, once', async () => {
    const request = vi.fn().mockResolvedValue({})

    setDraftSkills({ packs: { taste: 'on' } })
    setDraftSkills({ skills: { maps: 'off' } })
    await claimDraftSkills('s1', request)
    await claimDraftSkills('s2', request)

    expect(request.mock.calls).toEqual([[{ packs: { taste: 'on' }, session_id: 's1', skills: { maps: 'off' } }]])
  })
})
