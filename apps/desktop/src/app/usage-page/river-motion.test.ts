// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import type { DrawOptions, Paint } from '../metal/engine'
import type { Shape } from '../metal/shapes'

import { layoutRiver } from './river-layout'
import { createRiverMotion } from './river-motion'

const flows = [
  { model: 'Opus', program: 'Claude Code', project: 'shop', usd: 900 },
  { model: 'Fable', program: 'Claude Code', project: 'relay', usd: 300 },
  { model: 'Opus', program: 'Hermes', project: 'relay', usd: 2 }
]

const river = layoutRiver(flows, 1000, 460)

type Call = { options: DrawOptions; shapes: readonly Shape[] }

function frame(motion: ReturnType<typeof createRiverMotion>, dt: number, hot: null | string = null, shown = river) {
  const calls: Call[] = []
  const names = new Map(shown.nodes.map(node => [node.id, document.createElement('li')]))

  const paint: Paint = {
    draw: (shapes, options = {}) => void calls.push({ options, shapes }),
    drops: () => {},
    dt,
    height: 460,
    ink: () => {},
    time: 1,
    width: 1000
  }

  const moving = motion.paint(paint, shown, hot, names)

  return { moving, names, strands: calls.filter(call => call.options.clip) }
}

/** How far to the right any segment ends. */
const reach = (strands: readonly Call[]) => Math.max(...strands.flatMap(({ shapes }) => shapes.map(({ a }) => a[2])))

describe('createRiverMotion', () => {
  it('stands complete in its one picture when motion is off', () => {
    const { names, strands } = frame(createRiverMotion(), Infinity)

    expect(reach(strands)).toBeGreaterThan(river.links.at(-1)!.x2 - 10)
    expect([...names.values()].every(name => !name.style.translate && !name.style.opacity)).toBe(true)
  })

  it('grows in from the left', () => {
    const motion = createRiverMotion()
    const reached = Array.from({ length: 150 }, () => frame(motion, 1 / 60)).map(({ strands }) => reach(strands))

    expect(reached[4]).toBeLessThan(river.links[0]!.x2)
    expect(reached.at(-1)).toBeGreaterThan(river.links.at(-1)!.x2 - 10)
    expect(reached).toEqual([...reached].sort((a, b) => a - b))
  })

  it('stays within what one draw call holds, whatever flows', () => {
    const flood = layoutRiver([flows[0]!], 1700, 460)

    expect(flood.links[0]!.width).toBeGreaterThan(200)
    expect(
      Math.max(...frame(createRiverMotion(), Infinity, null, flood).strands.map(call => call.shapes.length))
    ).toBeLessThanOrEqual(64)
  })

  it('draws a strand in pieces that meet exactly', () => {
    const single = layoutRiver([flows[2]!], 1000, 460)

    const clips = frame(createRiverMotion(), Infinity, null, single)
      .strands.map(({ options }) => options.clip!)
      .filter(([x]) => x < single.links[0]!.x2 - 10)

    const starts = [...new Set(clips.map(([x]) => x))].sort((a, b) => a - b)
    const ends = [...new Set(clips.map(([x, , width]) => x + width))].sort((a, b) => a - b)

    expect(starts.length).toBeGreaterThan(3)
    expect(ends.slice(0, -1)).toEqual(starts.slice(1))
  })

  it('lights what runs through the node under the pointer and dims the rest', () => {
    const motion = createRiverMotion()
    frame(motion, Infinity)
    const { strands } = frame(motion, Infinity, '2|shop')

    expect(new Set(strands.map(({ options, shapes }) => `${options.alpha} ${shapes[0]!.b[2]}`))).toEqual(
      new Set(['1 0.3', '0.4 0'])
    )
    expect(new Set(frame(motion, Infinity).strands.map(call => call.options.alpha)).size).toBe(1)
  })

  it('moves to new numbers, takes the names along and lets go of what is gone', () => {
    const motion = createRiverMotion()
    frame(motion, Infinity)
    const next = layoutRiver([{ ...flows[0]!, usd: 1 }, flows[2]!], 1000, 460)
    const { names } = frame(motion, 1 / 60, null, next)

    expect([...names.values()].some(name => name.style.translate)).toBe(true)

    for (let index = 0; index < 180; index += 1) {
      frame(motion, 1 / 60, null, next)
    }

    const settled = frame(motion, 1 / 60, null, next)
    expect([...settled.names.values()].every(name => !name.style.translate)).toBe(true)
    expect(settled.strands).toHaveLength(frame(createRiverMotion(), Infinity, null, next).strands.length)
    expect(settled.moving).toBe(true)
  })
})
