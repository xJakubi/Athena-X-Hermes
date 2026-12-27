import { describe, expect, it } from 'vitest'

import { Burn, BURN_S } from './burn'
import { Fold, type FoldGoal, FOOT } from './fold'

const goal = (id: string, open = true, size = 40): FoldGoal => ({ id, open, size })

function settle(fold: Fold): number[] {
  const heights = [fold.height]

  for (let frame = 0; frame < 600 && fold.step(1 / 60); frame += 1) {
    heights.push(fold.height)
  }

  heights.push(fold.height)

  return heights
}

describe("the height of a row's windows", () => {
  it('goes to its goal without a jump and never past it', () => {
    const fold = new Fold()
    fold.set([goal('own', true, 28), goal('a')], false)

    const heights = settle(fold)
    const steps = heights.slice(1).map((height, index) => height - heights[index]!)

    expect(fold.goal).toBe(68 + FOOT)
    expect(heights.at(-1)).toBe(fold.goal)
    expect(Math.max(...heights)).toBe(fold.goal)
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...steps)).toBeLessThan(fold.goal / 6)
  })

  it('knows where it is going from the first moment, for the list that counts with it', () => {
    const fold = new Fold()
    fold.set([goal('a')], false)

    expect([fold.height, fold.goal]).toEqual([0, 40 + FOOT])
  })

  it('is there at once when nobody sees it move', () => {
    const fold = new Fold()
    fold.set([goal('a'), goal('b')], true)

    expect([fold.moving, fold.height]).toEqual([false, 80 + FOOT])
  })

  it('folds one window while the ones below move up, and says when it is shut', () => {
    const fold = new Fold()
    fold.set([goal('a'), goal('b')], true)
    fold.set([goal('a', false), goal('b')], false)
    expect(fold.shut).toEqual([])

    settle(fold)

    expect(fold.shut).toEqual(['a'])
    expect(fold.placed().find(cell => cell.id === 'b')?.y).toBe(0)
    expect(fold.height).toBe(40 + FOOT)
  })

  it('has heights the browser can keep exactly', () => {
    const fold = new Fold()
    fold.set([goal('a', true, 39)], false)

    expect(settle(fold).every(height => Number.isInteger(height * 8))).toBe(true)
  })
})

describe('the light line', () => {
  it('burns down on its own and rises only with an event', () => {
    const burn = new Burn()

    expect(burn.level(0)).toBe(0)
    expect(burn.feed(0.6, 0)).toBe(0.6)
    expect(burn.level(2000)).toBeLessThan(0.6)
    expect(burn.level(BURN_S * 1000)).toBe(0)
  })

  it('never holds more than one line of light', () => {
    const burn = new Burn()
    burn.feed(0.8, 0)

    expect(burn.feed(0.8, 100)).toBe(1)
  })
})
