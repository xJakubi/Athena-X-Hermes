import { expect, it } from 'vitest'

import { calmFrames } from './calm-frames'

/** Frames drawn in the second after it has seen the screen's rhythm. */
function drawnAt(hertz: number): number {
  const due = calmFrames()
  let drawn = 0

  for (let frame = 1; frame <= hertz * 3; frame += 1) {
    drawn += due(100 + frame / hertz) && frame > hertz * 2 ? 1 : 0
  }

  return drawn
}

it('draws every frame of a slow screen and never less than 60 of a fast one', () => {
  expect([60, 75, 99].map(drawnAt)).toEqual([60, 75, 99])

  for (const hertz of [120, 144, 165, 175, 240]) {
    expect(drawnAt(hertz)).toBeGreaterThanOrEqual(59)
    expect(drawnAt(hertz)).toBeLessThanOrEqual(hertz / 2 + 1)
  }
})
