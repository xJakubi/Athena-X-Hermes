import { describe, expect, it } from 'vitest'

import { boundsOf } from './engine'
import { ball, box, segment } from './shapes'
import { Spring } from './spring'

describe('Spring', () => {
  it('arrives, rests exactly on its goal and stays there', () => {
    const spring = new Spring(0, 170, 18)
    spring.to = 1

    for (let frame = 0; frame < 240; frame += 1) {
      spring.step(1 / 60)
    }

    expect(spring.value).toBe(1)
    expect(spring.resting).toBe(true)
  })

  it('goes straight to its goal when motion is off', () => {
    const spring = new Spring(4)
    spring.to = 9

    expect(spring.step(Infinity)).toBe(9)
    expect(spring.speed).toBe(0)
  })

  it('survives a long frame with a stiff spring', () => {
    const spring = new Spring(0, 900, 30)
    spring.to = 1

    for (let frame = 0; frame < 60; frame += 1) {
      expect(Math.abs(spring.step(0.05))).toBeLessThan(2)
    }
  })
})

describe('boundsOf', () => {
  it('covers every shape of a call, segments by both ends and their thickness', () => {
    expect(boundsOf([box(10, 10, 5, 5), segment([0, 30], [40, 20], 2, 3)], 1)).toEqual([-4, 4, 44, 34])
  })

  it('counts a stretched ball at its stretched size', () => {
    expect(boundsOf([ball(0, 0, 10, { sx: 2 })], 0)).toEqual([-20, -10, 20, 10])
  })
})
