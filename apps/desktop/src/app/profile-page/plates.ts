import { Spring } from '@/app/metal/spring'

import type { Level, PlacedDay } from './activity'

/** The plates of the year calendar: where each one stands, how it moves and which ones are drawn together. */

/** Between two plates, and the height of the row of month names above them. Both also in profile-page.css. */
export const GAP = 3
/** Seven columns times this many weeks fit in one draw call. */
const WEEKS_PER_BATCH = 9

export interface PlateGrid {
  /** Side of a plate. */
  cell: number
  /** From one plate to the next. */
  pitch: number
  /** Top of the first row. */
  top: number
}

/** The grid the browser lays out: square cells as wide as the columns allow, seven rows, months above. */
export function plateGrid(width: number, height: number, columns: number): PlateGrid {
  const pitch = (width + GAP) / columns

  return { cell: pitch - GAP, pitch, top: height - pitch * 7 + GAP }
}

export const plateAt = ({ cell, pitch, top }: PlateGrid, { column, row }: { column: number; row: number }) => ({
  x: (column - 1) * pitch + cell / 2,
  y: top + (row - 1) * pitch + cell / 2
})

/** Seconds until a plate rises after the page has opened: a wave from the first week to today. */
export const delayOf = ({ column, row }: { column: number; row: number }): number => column * 0.014 + row * 0.022

/** How far a plate follows the one under the pointer: all of it at the same place, a little next to it, else nothing. */
export function follow(columns: number, rows: number): number {
  const far = columns * columns + rows * rows

  return far > 4 ? 0 : far ? 0.42 * Math.exp(-far * 0.62) : 1
}

/** How busy a day was, 0 to 1. The larger layer counts; the other one adds to it. */
export const busyness = (silver: number, light: number): number =>
  Math.min(1, Math.max(silver, light) + Math.min(silver, light) * 0.25)

export class Plate {
  lift = new Spring(0, 260, 19)
  light = new Spring(0, 120, 17)
  rise = new Spring(0, 130, 13)
  silver = new Spring(0, 120, 17)

  constructor(
    public column: number,
    public row: number
  ) {}

  /** Plates of one finish are drawn together: 0 empty, 1 to 4 more and more silver, 5 dark with light in it. */
  get finish(): number {
    return Math.round(this.silver.value * 4) || (this.light.value > 0.02 ? 5 : 0)
  }

  get busy(): number {
    return busyness(this.silver.value, this.light.value)
  }

  /** Moves on by `dt` and says whether it still moves. */
  step(dt: number): boolean {
    const { lift, light, rise, silver } = this

    lift.step(dt)
    light.step(dt)
    rise.step(dt)
    silver.step(dt)

    return !(lift.resting && light.resting && rise.resting && silver.resting)
  }
}

export interface PlateDay extends PlacedDay {
  light: Level
  silver: Level
}

/**
 * The draw calls for these plates. Shapes of a call share one finish, and a call stays within a few weeks: the graphics
 * card then compares every pixel with the plates near it only, not with the whole year.
 */
export function batchesOf(plates: readonly Plate[]): Plate[][] {
  const batches = new Map<number, Plate[]>()

  for (const plate of plates) {
    const key = Math.floor((plate.column - 1) / WEEKS_PER_BATCH) * 8 + plate.finish
    const batch = batches.get(key)

    if (batch) {
      batch.push(plate)
    } else {
      batches.set(key, [plate])
    }
  }

  return [...batches.values()]
}
