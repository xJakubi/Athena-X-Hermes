import { describe, expect, it } from 'vitest'

import { MAX_SHAPES } from '@/app/metal/shaders'

import { batchesOf, busyness, delayOf, follow, GAP, Plate, plateAt, plateGrid } from './plates'

const WEEKS = 54

const year = () =>
  Array.from({ length: 371 }, (_, index) => {
    const plate = new Plate(Math.floor(index / 7) + 1, (index % 7) + 1)
    plate.silver.set((index % 5) / 4)
    plate.light.set(index % 3 ? 0 : 0.5)

    return plate
  })

describe('plates', () => {
  it('stand where the browser lays out the cells', () => {
    const width = 1080 - GAP
    const grid = plateGrid(width, 20 + GAP + 7 * 20 - GAP, WEEKS)

    expect(grid).toEqual({ cell: 17, pitch: 20, top: 23 })
    expect(plateAt(grid, { column: 1, row: 1 })).toEqual({ x: 8.5, y: 31.5 })
    expect(plateAt(grid, { column: WEEKS, row: 7 }).x + grid.cell / 2).toBe(width)
  })

  it('rise as a wave that is through in about a second', () => {
    expect(delayOf({ column: 1, row: 1 })).toBeLessThan(delayOf({ column: 1, row: 7 }))
    expect(delayOf({ column: 10, row: 1 })).toBeLessThan(delayOf({ column: 40, row: 1 }))
    expect(delayOf({ column: WEEKS, row: 7 })).toBeLessThan(1)
  })

  it('follow the one under the pointer a little, and only next to it', () => {
    expect(follow(0, 0)).toBe(1)
    expect(follow(1, 0)).toBeGreaterThan(follow(1, 1))
    expect(follow(1, 0)).toBeLessThan(0.3)
    expect(follow(-1, 0)).toBe(follow(0, 1))
    expect(follow(3, 0)).toBe(0)
  })

  it('stand higher the busier the day was, whichever layer says so', () => {
    expect(busyness(0, 0)).toBe(0)
    expect(busyness(0.5, 0)).toBe(busyness(0, 0.5))
    expect(busyness(0.5, 0.5)).toBeGreaterThan(busyness(0.5, 0))
    expect(busyness(1, 1)).toBe(1)
  })

  it('are drawn once each, in few calls that the graphics card can hold', () => {
    const plates = year()
    const batches = batchesOf(plates)

    expect(batches.flat()).toHaveLength(plates.length)
    expect(new Set(batches.flat()).size).toBe(plates.length)
    expect(Math.max(...batches.map(batch => batch.length))).toBeLessThanOrEqual(MAX_SHAPES)
    expect(batches.length).toBeLessThanOrEqual(36)

    for (const batch of batches) {
      expect(new Set(batch.map(plate => plate.finish)).size).toBe(1)
    }
  })

  it('never put more than a call holds into one batch when every day is alike', () => {
    const plates = Array.from({ length: 371 }, (_, index) => new Plate(Math.floor(index / 7) + 1, (index % 7) + 1))

    expect(batchesOf(plates)).toHaveLength(6)
    expect(Math.max(...batchesOf(plates).map(batch => batch.length))).toBeLessThanOrEqual(MAX_SHAPES)
  })

  it('come to rest, so that nothing is drawn any more', () => {
    const plate = new Plate(1, 1)
    plate.rise.to = 1
    plate.lift.to = 1
    let frames = 0

    while (plate.step(1 / 60) && frames < 600) {
      frames += 1
    }

    expect(frames).toBeLessThan(180)
    expect(plate.rise.value).toBe(1)
    expect(plate.step(1 / 60)).toBe(false)
  })
})
