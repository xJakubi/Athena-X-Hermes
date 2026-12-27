import { describe, expect, it } from 'vitest'

import { Frost } from './frost'
import { placeImage } from './layers'

const run = (frost: Frost, seconds: number) => {
  for (let left = seconds; left > 0; left -= 0.016) {
    frost.step(0.016)
  }
}

describe('Frost', () => {
  it('waits for as long as nothing arrives', () => {
    const frost = new Frost()
    run(frost, 60)

    expect([frost.turn, frost.clear, frost.open.value, frost.over]).toEqual([0, 0, 0, false])
  })

  it('gets clearer with every preview, and never clears for one', () => {
    const frost = new Frost()
    const seen = [1, 2, 3, 4, 5].map(() => {
      frost.arrive(false)
      run(frost, 4)

      return frost.open.value
    })

    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    expect(seen.at(-1)).toBeLessThan(0.9)
    expect([frost.turn, frost.clear, frost.over]).toEqual([1, 0, false])
  })

  it('knows whether a picture came before the newest one', () => {
    const frost = new Frost()
    frost.arrive(false)
    expect(frost.was).toBe(0)
    frost.arrive(false)
    expect(frost.was).toBe(1)
  })

  it('clears once the finished picture is there, and ignores a late preview', () => {
    const frost = new Frost()
    expect(frost.arrive(true)).toBe(true)
    run(frost, 0.5)
    expect(frost.clear).toBe(0)
    expect(frost.arrive(false)).toBe(false)
    run(frost, 1)
    expect(frost.over).toBe(false)
    run(frost, 1.2)
    expect(frost.over).toBe(true)
  })

  it('is there at once without motion', () => {
    const frost = new Frost()
    frost.arrive(false)
    frost.step(Infinity)
    expect([frost.turn, frost.clear]).toEqual([1, 0])
    frost.arrive(true)
    frost.step(Infinity)
    expect(frost.over).toBe(true)
  })
})

describe('placeImage', () => {
  it('fits the picture in the middle and never enlarges it', () => {
    expect(placeImage(1536, 1024, 768, 768)).toEqual({ height: 512, width: 768, x: 0, y: 128 })
    expect(placeImage(400, 200, 1000, 1000)).toEqual({ height: 200, width: 400, x: 300, y: 400 })
  })
})
