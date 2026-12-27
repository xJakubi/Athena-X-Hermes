// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AgentOrb } from '@/components/ui/agent-orb'
import { AgentOrbPicker } from '@/components/ui/agent-orb-picker'
import { AGENT_PLACES, placeIndex } from '@/lib/agent-places'
import { mirrorOrbAppearanceToPortal } from '@/plugins/hermes-bots/data'
import { $agentPlaces, givePlaces } from '@/store/agent-places'
import {
  $portalAgentAvatars,
  $portalAgentPhotos,
  DEFAULT_AGENT_AVATAR_INDEX,
  defaultAvatarIndexFor,
  dropPortalAgentAvatar,
  formatOrbShape,
  parseOrbShape,
  PORTAL_AVATAR_COUNT,
  rekeyPortalAgentAvatar,
  resolvePortalAgentAvatar,
  setPortalAgentAvatar
} from '@/store/portal-agent-avatar'
import { $profileColors, setProfileColor } from '@/store/profile'

beforeEach(() => {
  window.localStorage.clear()
  $portalAgentAvatars.set({})
  $portalAgentPhotos.set({})
  $profileColors.set({})
  $agentPlaces.set({})
})

afterEach(() => {
  cleanup()
})

describe('portal-agent-avatar (HADESK-232/233)', () => {
  it('encodes and parses orb shape tokens cleanly', () => {
    expect(formatOrbShape(30)).toBe('orb:30')
    expect(formatOrbShape(137, true)).toBe('orb:137:inv')
    expect(parseOrbShape('orb:30')).toEqual({ index: 30, inverted: false })
    expect(parseOrbShape('orb:137:inv')).toEqual({ index: 137, inverted: true })
    expect(parseOrbShape('orb:256')).toBeNull()
    expect(parseOrbShape('blobatar')).toBeNull()
  })

  it('assigns Figma avatar-031 blue to default/hermes and deterministic 0..255 indices to named agents', () => {
    expect(defaultAvatarIndexFor('default')).toBe(DEFAULT_AGENT_AVATAR_INDEX)
    expect(defaultAvatarIndexFor('hermes')).toBe(DEFAULT_AGENT_AVATAR_INDEX)

    const idx = defaultAvatarIndexFor('ped-operations')
    expect(idx).toBeGreaterThanOrEqual(0)
    expect(idx).toBeLessThan(PORTAL_AVATAR_COUNT)
    expect(defaultAvatarIndexFor('ped-operations')).toBe(idx)

    const defaultResolved = resolvePortalAgentAvatar('default', {}, {})
    expect(defaultResolved.index).toBe(30)
    expect(defaultResolved.mask.id).toBe('blue')
  })

  it('supports default-agent mask overrides, rekeys on rename, and drops on delete', () => {
    setProfileColor('default', '#00f279')
    setPortalAgentAvatar('default', { index: 137, inverted: true })

    const resolved = resolvePortalAgentAvatar('default', $portalAgentAvatars.get(), $profileColors.get())
    expect(resolved).toMatchObject({ index: 137, inverted: true, mask: { id: 'green', solid: '#007a3d' } })

    setPortalAgentAvatar('research', { index: 90, inverted: false })
    rekeyPortalAgentAvatar('research', 'analyst')
    expect($portalAgentAvatars.get().research).toBeUndefined()
    expect($portalAgentAvatars.get().analyst).toEqual({ index: 90, inverted: false })

    dropPortalAgentAvatar('analyst')
    expect($portalAgentAvatars.get().analyst).toBeUndefined()
  })

  it('mirrors Bot Mode orb & color saves into redesign avatar and color stores', () => {
    mirrorOrbAppearanceToPortal('hiring', { color: '#6d28d9', image: null, shape: 'orb:158:inv' })

    const resolved = resolvePortalAgentAvatar('hiring', $portalAgentAvatars.get(), $profileColors.get())
    expect(resolved).toMatchObject({ image: null, index: 158, inverted: true, mask: { id: 'violet' } })
  })

  it('isolates same-named agents across local and remote gateways (HADESK-291)', () => {
    const localPhoto = 'data:image/png;base64,local-photo'

    setPortalAgentAvatar('writer', { image: localPhoto, index: 44, inverted: true, color: '#ff33aa' })
    $profileColors.set({ ...$profileColors.get(), writer: '#ff33aa' })
    setPortalAgentAvatar('writer', { index: 12, inverted: false }, 'conn-a')

    expect($portalAgentAvatars.get()['conn-a:writer']).toMatchObject({ index: 12, inverted: false })

    const localResolved = resolvePortalAgentAvatar(
      'writer',
      $portalAgentAvatars.get(),
      $profileColors.get(),
      undefined,
      'local'
    )
    expect(localResolved).toMatchObject({ image: localPhoto, index: 44, inverted: true })

    const connA = resolvePortalAgentAvatar(
      'writer',
      $portalAgentAvatars.get(),
      $profileColors.get(),
      undefined,
      'conn-a'
    )
    expect(connA).toMatchObject({ image: null, index: 12, inverted: false })

    const connB = resolvePortalAgentAvatar(
      'writer',
      $portalAgentAvatars.get(),
      $profileColors.get(),
      undefined,
      'conn-b'
    )
    expect(connB.image).toBeNull()
    expect(connB.index).toBe(defaultAvatarIndexFor('writer'))
    expect(connB.inverted).toBe(false)
  })

  it('never lets an orb default replace a custom photo', () => {
    const photo = 'data:image/jpeg;base64,custom-photo'

    setPortalAgentAvatar('writer', { image: photo }, 'conn-a')
    setPortalAgentAvatar('writer', { index: 158, inverted: true }, 'conn-a')

    const resolved = resolvePortalAgentAvatar(
      'writer',
      $portalAgentAvatars.get(),
      $profileColors.get(),
      { shape: 'orb:5' },
      'conn-a'
    )
    expect(resolved).toMatchObject({ image: photo, index: 5, inverted: false })

    const { container } = render(<AgentOrb connectionId="conn-a" profile="writer" />)
    expect(container.querySelector('.portal-agent-orb-photo')?.getAttribute('src')).toBe(photo)

    setPortalAgentAvatar('writer', { image: null }, 'conn-a')
    expect(
      resolvePortalAgentAvatar('writer', $portalAgentAvatars.get(), $profileColors.get(), undefined, 'conn-a').image
    ).toBeNull()
  })

  it('gives every place in the picker, marks the one the agent has, and saves a pick like the old artwork', () => {
    const onIndex = vi.fn()

    render(<AgentOrbPicker onIndex={onIndex} profile="solo" />)

    const choices = screen.getByRole('group', { name: 'Agent picture' }).querySelectorAll('button')
    expect(choices).toHaveLength(AGENT_PLACES.length)
    expect([...choices].filter(choice => choice.getAttribute('aria-pressed') === 'true')).toEqual([
      screen.getByRole('button', { name: 'Doorway' })
    ])

    fireEvent.click(screen.getByRole('button', { name: 'Iceberg' }))
    const picked = placeIndex('iceberg')
    expect(onIndex).toHaveBeenCalledWith(picked)
    expect(parseOrbShape(formatOrbShape(picked))).toEqual({ index: picked, inverted: false })

    setPortalAgentAvatar('solo', { index: picked })
    const { container } = render(<AgentOrb profile="solo" />)
    expect(container.querySelector<HTMLElement>('.portal-agent-orb')?.dataset.place).toBe('iceberg')
  })

  it('keeps the place through a rename, and through artwork saved by a Hermes without places', () => {
    const placeOf = (profile: string) =>
      resolvePortalAgentAvatar(profile, $portalAgentAvatars.get(), {}, { shape: 'orb:12' }).place.id

    givePlaces(['default', 'writer', 'solo'])
    const own = placeOf('writer')
    rekeyPortalAgentAvatar('writer', 'author')
    expect(placeOf('author')).toBe(own)

    rekeyPortalAgentAvatar('solo', 'alone')
    expect(placeOf('alone')).toBe('doorway')
    dropPortalAgentAvatar('alone')
    expect(Object.values($agentPlaces.get())).not.toContain('doorway')
  })
})
