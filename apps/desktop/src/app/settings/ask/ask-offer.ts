import type { AskMatch } from './ask-match'
import type { OfferWords } from './ask-wishes'
import type { Push } from './ask-words'

/** A setting as it is now, and the way to change it. What the card draws and what it offers both come from this. */
export type AskLive =
  | {
      disabled?: boolean
      kind: 'switch'
      on: boolean
      /** The switch says the opposite of the wish: "Mute sounds" is on when sounds are off. */
      reversed?: boolean
      set: (on: boolean) => void
    }
  | {
      disabled?: boolean
      kind: 'range'
      max: number
      min: number
      /** How far one offered change goes. */
      leap: number
      say: (value: number) => string
      set: (value: number) => void
      step: number
      value: number
    }
  | {
      kind: 'choice'
      options: readonly { id: string; label: string }[]
      /** The choices that mean off and on, where there are such. */
      off?: string
      on?: string
      /** The options run from least to most, so "more" is the next one. */
      ordered?: boolean
      set: (id: string) => void
      value: string
    }
  | { kind: 'fact'; text: string }

export type AskOffer = { apply: () => void; label: string } | { settled: string }

const UP = new Set<Push>(['more', 'on'])

function offerSwitch(live: Extract<AskLive, { kind: 'switch' }>, push: Push, words: OfferWords): AskOffer {
  const wish = UP.has(push)
  const on = live.reversed ? !wish : wish

  if (live.on === on) {
    return { settled: wish ? 'Already on' : 'Already off' }
  }

  return { apply: () => live.set(on), label: wish ? (words.on ?? 'Turn it on') : (words.off ?? 'Turn it off') }
}

function offerRange(live: Extract<AskLive, { kind: 'range' }>, push: Push, words: OfferWords): AskOffer | null {
  if (push === 'on') {
    return null
  }

  const goal = push === 'off' ? live.min : live.value + (push === 'more' ? live.leap : -live.leap)
  const next = Math.min(live.max, Math.max(live.min, goal))

  if (next === live.value) {
    return {
      settled: push === 'more' ? (words.most ?? 'Already at the most') : (words.least ?? 'Already at the least')
    }
  }

  return {
    apply: () => live.set(next),
    label: push === 'more' ? (words.more ?? 'More') : push === 'less' ? (words.less ?? 'Less') : 'Turn it off'
  }
}

function offerChoice(
  live: Extract<AskLive, { kind: 'choice' }>,
  push: null | Push,
  goal: null | string,
  words: OfferWords
): AskOffer | null {
  const pick = (id: string | undefined, label?: string): AskOffer | null => {
    const option = live.options.find(each => each.id === id)

    if (!option) {
      return null
    }

    return option.id === live.value
      ? { settled: `Already ${option.label}` }
      : { apply: () => live.set(option.id), label: label ?? `Use ${option.label}` }
  }

  if (goal) {
    return pick(goal)
  }

  if (live.ordered && (push === 'more' || push === 'less')) {
    const next = live.options.findIndex(option => option.id === live.value) + (push === 'more' ? 1 : -1)

    if (next < 0 || next >= live.options.length) {
      return {
        settled: push === 'more' ? (words.most ?? 'Already at the most') : (words.least ?? 'Already at the least')
      }
    }

    return pick(live.options[next]!.id, push === 'more' ? words.more : words.less)
  }

  return push === 'on' ? pick(live.on, words.on) : push ? pick(live.off, words.off) : null
}

/**
 * The change the sentence asked for, as a button. It is only ever offered: typing alone never changes a setting. Null
 * when the sentence names a setting without saying what should happen to it.
 */
export function offerFor(
  live: AskLive | null,
  { goal, push }: Pick<AskMatch, 'goal' | 'push'>,
  words: OfferWords = {}
): AskOffer | null {
  if (!live || live.kind === 'fact') {
    return null
  }

  if (live.kind === 'choice') {
    return offerChoice(live, push, goal, words)
  }

  if (live.disabled || !push) {
    return null
  }

  return live.kind === 'switch' ? offerSwitch(live, push, words) : offerRange(live, push, words)
}
