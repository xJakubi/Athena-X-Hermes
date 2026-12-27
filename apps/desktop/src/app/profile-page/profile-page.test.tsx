import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { $gateway } from '@/store/gateway'
import { $profileCard } from '@/store/profile-card'

import { ProfilePage } from './index'

const CARD = { about: 'Old', github: '', likes: '', name: 'Robin', notes: '', replies: '', resources: [] }
const request = vi.fn()

beforeEach(() => {
  $gateway.set({ request } as never)
  $profileCard.set(CARD)
})

afterEach(() => {
  cleanup()
  request.mockReset()
  $gateway.set(null)
  $profileCard.set(null)
})

const about = () => screen.getByLabelText<HTMLTextAreaElement>('About me')

const write = (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

it('keeps refused text in its field and says why', async () => {
  request.mockRejectedValue(new Error('About me can be at most 2,000 characters.'))
  render(<ProfilePage />)
  write(about(), 'Far too long')

  expect(await screen.findByText('About me can be at most 2,000 characters.')).toBeTruthy()
  expect(about().value).toBe('Far too long')
})

it('shows what was stored once it is saved', async () => {
  request.mockResolvedValue({ card: { ...CARD, about: 'New' } })
  render(<ProfilePage />)
  write(about(), 'New  ')

  expect(await screen.findByText('Saved')).toBeTruthy()
  await waitFor(() => expect(about().value).toBe('New'))
  expect(request).toHaveBeenCalledWith('profile_card.set', { card: { about: 'New  ' } })
})

it('keeps a new resource whose link was refused', async () => {
  request.mockRejectedValue(new Error('That is not a link or a full path.'))
  render(<ProfilePage />)
  fireEvent.click(screen.getByRole('button', { name: 'Add a resource' }))
  write(screen.getByLabelText('Link or folder'), 'nonsense')

  expect(await screen.findByText('That is not a link or a full path.')).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('Link or folder').value).toBe('nonsense')
})
