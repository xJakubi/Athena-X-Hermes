import { atom } from 'nanostores'

import { persistentAtom } from '@/lib/persisted'

import { readTone, type Tone } from './tone'

export const COMPANION_NAME = 'Wall-E'

export const COMPANION_SIZES = { large: 196, medium: 156, small: 122 } as const
export type CompanionSize = keyof typeof COMPANION_SIZES

export interface CompanionSettings {
  /** Sulks before he says sorry. */
  cheeky: boolean
  /** Where the user put him: pixels from the window's right and top edge to his feet. Null is the top right. */
  home: { right: number; top: number } | null
  shown: boolean
  size: CompanionSize
  talks: boolean
  wanders: boolean
}

const DEFAULTS: CompanionSettings = {
  cheeky: true,
  home: null,
  shown: true,
  size: 'medium',
  talks: true,
  wanders: true
}

export const $companion = persistentAtom<CompanionSettings>('hermes.desktop.companion.v1', DEFAULTS, {
  decode: raw => {
    try {
      const saved = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<CompanionSettings>) }

      return saved.size in COMPANION_SIZES ? saved : { ...saved, size: DEFAULTS.size }
    } catch {
      return DEFAULTS
    }
  },
  encode: value => JSON.stringify(value)
})

export const setCompanion = (changes: Partial<CompanionSettings>): void =>
  $companion.set({ ...$companion.get(), ...changes })

/** How the last message was meant. A new object each time, so the same tone twice is still two messages. */
export const $heardTone = atom<null | { tone: Tone }>(null)

/** Commands are for the app, not for him. */
export function overhear(message: string): void {
  if (message.trim() && !message.trimStart().startsWith('/')) {
    $heardTone.set({ tone: readTone(message) })
  }
}
