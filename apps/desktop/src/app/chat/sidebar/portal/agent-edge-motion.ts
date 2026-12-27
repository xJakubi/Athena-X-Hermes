import type { Paint, Rgb, Wave } from '../../../metal/engine'
import { box } from '../../../metal/shapes'
import { clamp, Spring } from '../../../metal/spring'

const FACE: Rgb = [0.075, 0.077, 0.088]
/** How much of the agent's colour is in the card itself. */
const TINT = 0.07
/** A push is over after this many seconds. */
const WAVE_S = 1.6
const RIM = 1.9
/** How bright the edge is: at rest, under the pointer, while the agent works. */
const LIGHT = { live: 1.15, pointed: 0.7, rest: 0.42 }

export interface EdgeState {
  /** One of the agent's chats is working. */
  live: boolean
  own: Rgb
  selected: boolean
}

export interface Edge {
  /** The pointer came in here: a wave runs along the edge from there. */
  enter: (x: number) => void
  /** Draws one frame and says whether something still moves. */
  frame: (state: EdgeState, paint: Paint) => boolean
  leave: () => void
}

export const rgbOf = (hex: string): Rgb => {
  const at = (from: number) => Number.parseInt(hex.slice(from, from + 2), 16) / 255

  return [at(1), at(3), at(5)]
}

/** The liquid metal round an agent's card. It is there for the open agent, the one pointed at and any that works; only
 *  the working one keeps moving, so a list at rest costs nothing. */
export function createEdge(): Edge {
  const shown = new Spring(0, 120, 20)
  const lit = new Spring(LIGHT.rest, 60, 14)
  let pointed = false
  let waves: Wave[] = []

  return {
    enter: x => {
      pointed = true
      waves = [...waves, { age: 0, amp: 5, x }]
    },
    frame: ({ live, own, selected }, { draw, dt, height, width }) => {
      shown.to = selected || pointed || live ? 1 : 0
      lit.to = live ? LIGHT.live : pointed ? LIGHT.pointed : LIGHT.rest
      shown.step(dt)
      lit.step(dt)
      waves = Number.isFinite(dt)
        ? waves.map(wave => ({ ...wave, age: wave.age + dt })).filter(wave => wave.age < WAVE_S)
        : []

      if (shown.value > 0.01) {
        const [r, g, b] = FACE.map((value, index) => value + (own[index]! - value) * TINT)

        draw([box(width / 2, height / 2, width / 2, height / 2, { lit: lit.value, rim: RIM, wave: 1 })], {
          alpha: clamp(shown.value),
          face: [r!, g!, b!, 1],
          ice: own,
          waves
        })
      }

      return live || waves.length > 0 || !shown.resting || !lit.resting
    },
    leave: () => {
      pointed = false
    }
  }
}
