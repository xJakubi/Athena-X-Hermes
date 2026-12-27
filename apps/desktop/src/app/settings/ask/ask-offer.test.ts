import { describe, expect, it, vi } from 'vitest'

import { type AskLive, type AskOffer, offerFor } from './ask-offer'

const choice = (value: string, more: Partial<Extract<AskLive, { kind: 'choice' }>> = {}) => ({
  kind: 'choice' as const,
  options: [
    { id: 'small', label: 'Small' },
    { id: 'medium', label: 'Medium' },
    { id: 'large', label: 'Large' }
  ],
  set: vi.fn(),
  value,
  ...more
})

const range = (value: number) => ({
  kind: 'range' as const,
  leap: 15,
  max: 100,
  min: 0,
  say: String,
  set: vi.fn(),
  step: 5,
  value
})

const toggle = (on: boolean, more: Partial<Extract<AskLive, { kind: 'switch' }>> = {}) => ({
  kind: 'switch' as const,
  on,
  set: vi.fn(),
  ...more
})

function press(offer: AskOffer | null) {
  if (!offer || 'settled' in offer) {
    throw new Error('there is nothing to press')
  }

  offer.apply()

  return offer.label
}

describe('the offered change', () => {
  it('switches the way the sentence points', () => {
    const live = toggle(true)

    expect(press(offerFor(live, { goal: null, push: 'off' }))).toBe('Turn it off')
    expect(live.set).toHaveBeenCalledExactlyOnceWith(false)
    expect(offerFor(live, { goal: null, push: 'on' })).toEqual({ settled: 'Already on' })
  })

  it('turns a switch around that says the opposite of the wish', () => {
    const muted = toggle(false, { reversed: true })

    expect(press(offerFor(muted, { goal: null, push: 'off' }, { off: 'Turn sounds off' }))).toBe('Turn sounds off')
    expect(muted.set).toHaveBeenCalledExactlyOnceWith(true)
    expect(offerFor(muted, { goal: null, push: 'on' })).toEqual({ settled: 'Already on' })
  })

  it('moves a range by its leap and stops at the ends', () => {
    const live = range(90)

    press(offerFor(live, { goal: null, push: 'more' }))
    expect(live.set).toHaveBeenLastCalledWith(100)
    press(offerFor(live, { goal: null, push: 'less' }))
    expect(live.set).toHaveBeenLastCalledWith(75)
    press(offerFor(live, { goal: null, push: 'off' }))
    expect(live.set).toHaveBeenLastCalledWith(0)
    expect(offerFor(range(100), { goal: null, push: 'more' }, { most: 'Already the loudest' })).toEqual({
      settled: 'Already the loudest'
    })
  })

  it('takes the next option of an ordered choice, or the one that was named', () => {
    const live = choice('medium', { ordered: true })

    expect(press(offerFor(live, { goal: null, push: 'more' }, { more: 'Make it bigger' }))).toBe('Make it bigger')
    expect(live.set).toHaveBeenLastCalledWith('large')
    expect(press(offerFor(live, { goal: 'small', push: 'more' }))).toBe('Use Small')
    expect(live.set).toHaveBeenLastCalledWith('small')
    expect(offerFor(choice('large', { ordered: true }), { goal: null, push: 'more' })).toHaveProperty('settled')
    expect(offerFor(live, { goal: 'medium', push: null })).toEqual({ settled: 'Already Medium' })
  })

  it('offers nothing it cannot do', () => {
    expect(offerFor(null, { goal: null, push: 'on' })).toBeNull()
    expect(offerFor({ kind: 'fact', text: 'On' }, { goal: null, push: 'off' })).toBeNull()
    expect(offerFor(toggle(true), { goal: null, push: null })).toBeNull()
    expect(offerFor(toggle(true, { disabled: true }), { goal: null, push: 'off' })).toBeNull()
    expect(offerFor(choice('small'), { goal: null, push: 'more' })).toBeNull()
    expect(offerFor(choice('small'), { goal: 'purple', push: null })).toBeNull()
    expect(offerFor(range(50), { goal: null, push: 'on' })).toBeNull()
  })

  it('changes nothing by itself', () => {
    const live = toggle(true)

    offerFor(live, { goal: null, push: 'off' })
    expect(live.set).not.toHaveBeenCalled()
  })
})
