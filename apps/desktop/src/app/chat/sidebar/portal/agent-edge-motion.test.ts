import { describe, expect, it } from 'vitest'

import type { DrawOptions, Paint } from '../../../metal/engine'
import type { Shape } from '../../../metal/shapes'

import { createEdge, type EdgeState, rgbOf } from './agent-edge-motion'

const FRAME = 1 / 60
const REST: EdgeState = { live: false, own: rgbOf('#ff404c'), selected: false }

function card() {
  const edge = createEdge()
  let drawn: { options?: DrawOptions; shape?: Shape } = {}

  const frame = (state: Partial<EdgeState>, dt = FRAME) => {
    drawn = {}

    return edge.frame({ ...REST, ...state }, {
      draw: ([shape], options) => void (drawn = { options, shape }),
      dt,
      height: 54,
      width: 290
    } as Paint)
  }

  const run = (state: Partial<EdgeState>, seconds: number) => {
    let moving = true

    for (let time = 0; time < seconds; time += FRAME) {
      moving = frame(state)
    }

    return moving
  }

  return { drawn: () => drawn, edge, frame, run }
}

describe('the liquid edge of an agent card', () => {
  it('draws nothing and rests on an agent that is not in use', () => {
    const { drawn, frame } = card()

    expect(frame({})).toBe(false)
    expect(drawn().shape).toBeUndefined()
  })

  it('comes up in the colour of the open agent, then rests', () => {
    const { drawn, run } = card()

    expect(run({ selected: true }, 2)).toBe(false)
    expect(drawn().options?.alpha).toBe(1)
    expect(drawn().options?.ice).toEqual(REST.own)
  })

  it('keeps moving, and brighter, only while the agent works', () => {
    const { drawn, run } = card()

    run({ selected: true }, 2)
    const rest = drawn().shape!.b[2]
    expect(run({ live: true }, 2)).toBe(true)
    expect(drawn().shape!.b[2]).toBeGreaterThan(rest * 2)
    expect(run({}, 3)).toBe(false)
    expect(drawn().shape).toBeUndefined()
  })

  it('sends a wave from where the pointer came in, and is still again after it left', () => {
    const { drawn, edge, run } = card()

    edge.enter(120)
    run({}, 0.2)
    expect(drawn().options?.waves?.[0]).toMatchObject({ x: 120 })
    edge.leave()
    expect(run({}, 3)).toBe(false)
    expect(drawn().shape).toBeUndefined()
  })

  it('is simply there with motion off', () => {
    const { drawn, edge, frame } = card()

    edge.enter(10)
    expect(frame({ selected: true }, Number.POSITIVE_INFINITY)).toBe(false)
    expect(drawn().options).toMatchObject({ alpha: 1, waves: [] })
  })
})
