import { describe, expect, it } from 'vitest'

import type { Paint } from '../metal/engine'
import type { Shape } from '../metal/shapes'

import { createPour, createSlab } from './search-metal'

const FRAME = 1 / 60
const styled = () => ({ style: {} as CSSStyleDeclaration })
const shift = ({ style }: { style: CSSStyleDeclaration }) => Number(/-?[\d.]+/.exec(style.transform)?.[0])

function sheet(width: number, height: number) {
  let drawn: readonly Shape[] = []

  return {
    drawn: () => drawn,
    paint: (dt: number): Paint => {
      drawn = []

      return { draw: shapes => void (drawn = shapes), dt, height, width } as Paint
    }
  }
}

describe('the search panel pouring in', () => {
  const panel = () => {
    const pour = createPour()
    const body = styled()
    const { drawn, paint } = sheet(380, 900)
    const run = (open: boolean, seconds: number) => {
      let moving = true

      for (let time = 0; time < seconds; time += FRAME) {
        moving = pour.frame(open, body, paint(FRAME))
      }

      return moving
    }

    return { body, drawn, paint, pour, run }
  }

  it('comes from the left edge and is readable in less than 200 ms', () => {
    const { body, run } = panel()

    run(true, FRAME)
    expect(shift(body)).toBeLessThan(-300)
    run(true, 0.18)
    expect(shift(body)).toBeGreaterThan(-20)
    run(true, 1)
    expect(shift(body)).toBe(0)
  })

  it('bulges along its free edge, more often in a taller window', () => {
    const { drawn, run } = panel()

    run(true, 1.5)
    const [plate, ...bulges] = drawn()
    expect(plate!.a[0] + plate!.a[2]).toBeCloseTo(380, 0)
    expect(bulges).toHaveLength(5)
    expect(bulges.every(bulge => Math.abs(bulge.a[0] - 376) < 0.5)).toBe(true)
  })

  it('comes to rest when nothing happens, and flows again when stirred', () => {
    const { pour, run } = panel()

    expect(run(true, 3)).toBe(true)
    expect(run(true, 8)).toBe(false)
    pour.stir()
    expect(run(true, FRAME * 2)).toBe(true)
  })

  it('pours back out within the time the CSS gives it', () => {
    const { drawn, run } = panel()

    run(true, 2)
    run(false, 0.34)
    const [plate] = drawn()
    expect(plate ? plate.a[0] + plate.a[2] : 0).toBeLessThan(20)
    expect(run(false, 1)).toBe(false)
    expect(drawn()).toHaveLength(0)
  })

  it('goes on from where it is when it is opened again on its way out', () => {
    const { body, run } = panel()

    run(true, 2)
    run(false, 0.08)
    const before = shift(body)
    run(true, FRAME)
    expect(Math.abs(shift(body) - before)).toBeLessThan(80)
  })

  it('is there at once when motion is off', () => {
    const { body, drawn, paint, pour } = panel()

    pour.frame(true, body, paint(Infinity))
    expect(shift(body)).toBe(0)
    expect(drawn().length).toBeGreaterThan(1)
    expect(drawn().every(({ a }) => a.every(Number.isFinite))).toBe(true)
    pour.frame(false, body, paint(Infinity))
    expect(drawn()).toHaveLength(0)
  })
})

describe('the slab under the chosen row', () => {
  const row = (offsetTop: number, offsetHeight = 36) => ({ offsetHeight, offsetTop })

  it('appears in its place, glides to the next row and rests there', () => {
    const slab = createSlab()
    const host = styled()
    const { drawn, paint } = sheet(356, 64)

    slab.frame(row(30), host, paint(FRAME))
    expect(shift(host)).toBe(30 + 18 - 32)

    for (let index = 0; index < 60; index += 1) {
      slab.frame(row(30), host, paint(FRAME))
    }

    expect(slab.frame(row(66), host, paint(FRAME))).toBe(true)
    expect(shift(host)).toBeGreaterThan(16)
    expect(shift(host)).toBeLessThan(40)

    let time = 0

    while (slab.frame(row(66), host, paint(FRAME)) && time < 3) {
      time += FRAME
    }

    expect(time).toBeLessThan(1)
    expect(shift(host)).toBe(52)
    expect(drawn()[0]!.a[3]).toBe(18)
  })

  it('does not fly past a hundred rows', () => {
    const slab = createSlab()
    const host = styled()
    const { paint } = sheet(356, 64)

    for (let index = 0; index < 60; index += 1) {
      slab.frame(row(0), host, paint(FRAME))
    }

    slab.frame(row(5000), host, paint(FRAME))
    expect(shift(host)).toBeGreaterThan(4500)
  })

  it('fades when no row is chosen', () => {
    const slab = createSlab()
    const { drawn, paint } = sheet(356, 64)

    expect(slab.frame(null, styled(), paint(FRAME))).toBe(false)
    expect(drawn()).toHaveLength(0)
    slab.frame(row(0), null, paint(Infinity))
    expect(drawn()).toHaveLength(1)
    slab.frame(null, null, paint(Infinity))
    expect(drawn()).toHaveLength(0)
  })
})
