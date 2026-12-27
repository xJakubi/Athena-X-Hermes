import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { $agentPlaces } from '@/store/agent-places'
import { $portalAgentPhotos, setPortalAgentAvatar } from '@/store/portal-agent-avatar'
import { setProfileColor } from '@/store/profile'

import { agentColor, useAgentLook } from './use-agent-look'

function Look() {
  const look = useAgentLook('writer')

  return <output>{`${look.image ? 'photo' : look.place.id} ${agentColor(look)}`}</output>
}

afterEach(() => {
  cleanup()
  $agentPlaces.set({})
  $portalAgentPhotos.set({})
})

// Both live in stores the lookup reads by itself, where the React compiler cannot see them.
it('follows a place that was just given and a photo that was just picked', () => {
  render(<Look />)
  expect(screen.getByRole('status').textContent).toBe('mountain #ff4fa8')

  act(() => $agentPlaces.set({ writer: 'arch' }))
  expect(screen.getByRole('status').textContent).toBe('arch #ff8fae')

  act(() => {
    setProfileColor('writer', '#00f279')
    setPortalAgentAvatar('writer', { image: 'data:image/png;base64,iVBORw0KGgo=' })
  })
  expect(screen.getByRole('status').textContent).toBe('photo #00f279')
})
