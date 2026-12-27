import { atom } from 'nanostores'

import { $gateway } from './gateway'

/** What the user wrote about himself on the Profile page. New chats start with it in their system prompt. */
export interface ProfileResource {
  note: string
  title: string
  url: string
}

export interface ProfileCard {
  about: string
  github: string
  likes: string
  name: string
  notes: string
  replies: string
  resources: ProfileResource[]
}

/** Null until the gateway has answered once. */
export const $profileCard = atom<null | ProfileCard>(null)

export async function loadProfileCard(): Promise<void> {
  const result = await $gateway.get()?.request<{ card: ProfileCard }>('profile_card.get', {})

  if (result) {
    $profileCard.set(result.card)
  }
}

/** Save the given fields; the stored card comes back, so a rejected or cleaned value never lingers. */
export async function saveProfileCard(changes: Partial<ProfileCard>): Promise<void> {
  const gateway = $gateway.get()

  if (!gateway) {
    throw new Error('Hermes is not connected.')
  }

  $profileCard.set((await gateway.request<{ card: ProfileCard }>('profile_card.set', { card: changes })).card)
}
