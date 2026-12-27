import { describe, expect, it, vi } from 'vitest'

import type { Paint } from '../../metal/engine'
import type { Shape } from '../../metal/shapes'

import { createAskMetal, type Placed } from './ask-metal'

const place = (offsetTop: number, offsetHeight: number): Placed => ({
  offsetHeight,
  offsetLeft: 0,
  offsetTop,
  offsetWidth: 640,
  style: {} as CSSStyleDeclaration
})

function stage() {
  const metal = createAskMetal()
  const bar = place(12, 64)
  const found = place(76, 40)
  const room = place(76, 40)
  let shapes: readonly Shape[] = []

  const frame = (dt: number) => metal.frame({ bar, found, room }, { draw: next => void (shapes = next), dt } as Paint)

  /** Runs until it rests, and says how long that took. */
  const settle = () => {
    let time = 0

    while (frame(1 / 60) && time < 5) {
      time += 1 / 60
    }

    return time
  }

  return { bar, found, frame, metal, room, settle, shapes: () => shapes }
}

describe('the metal of the ask bar', () => {
  it('rests as one bar when nothing is asked', () => {
    const { frame, shapes } = stage()

    expect(frame(1 / 60)).toBe(false)
    expect(shapes()).toHaveLength(1)
  })

  it('pours a card out of the bar and comes to rest in its place', () => {
    const { bar, found, frame, metal, room, settle, shapes } = stage()

    frame(1 / 60)
    const card = place(90, 72)
    metal.cards.set('a', card)
    Object.assign(found, { offsetHeight: 86 })

    expect(frame(1 / 60)).toBe(true)
    expect(Number(card.style.opacity)).toBe(0)
    expect(settle()).toBeLessThan(1.6)
    expect(shapes()).toHaveLength(2)
    expect(shapes()[1]!.a[1]).toBeCloseTo(126, 0)
    expect(shapes()[1]!.a[2]).toBeCloseTo(bar.offsetWidth / 2, 0)
    expect(Number(card.style.opacity)).toBe(1)
    expect(room.style.height).toBe('86.0px')
  })

  it('takes a card back into the bar and then forgets it', () => {
    const { frame, metal, settle, shapes } = stage()

    metal.cards.set('a', place(90, 72))
    settle()
    metal.cards.delete('a')
    frame(1 / 60)
    expect(shapes()).toHaveLength(2)
    settle()
    expect(shapes()).toHaveLength(1)
  })

  it('glides a card that moves up the list, and its metal with it', () => {
    const { frame, metal, settle } = stage()
    const card = place(174, 72)

    metal.cards.set('a', place(90, 72)).set('b', card)
    settle()
    metal.cards.delete('a')
    Object.assign(card, { offsetTop: 90 })
    frame(1 / 60)

    const start = Number(/-?[\d.]+/.exec(card.style.transform)?.[0])
    expect(start).toBeGreaterThan(60)
    settle()
    expect(card.style.transform).toBe('translateY(0.0px)')
  })

  it('is there at once when motion is off', () => {
    const { frame, metal, shapes } = stage()
    const card = place(90, 72)

    metal.cards.set('a', card)
    metal.flash('a')
    expect(frame(Infinity)).toBe(false)
    expect(shapes()).toHaveLength(2)
    expect(Number(card.style.opacity)).toBe(1)
  })

  it('waits for its places', () => {
    const draw = vi.fn()

    expect(createAskMetal().frame({ bar: null, found: null, room: null }, { draw, dt: 1 } as unknown as Paint)).toBe(
      false
    )
    expect(draw).not.toHaveBeenCalled()
  })
})
