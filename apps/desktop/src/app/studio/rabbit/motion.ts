/** How he moves, without a pixel: he stands still, and while Hermes works he looks out of a car window. */

/** km/h; what he picked. */
export const TOP_SPEED = 200
/** From here on his eyes are fully lit. */
const EYES_LIT = 40
/** Mostly the wind comes from the front. Towards the end of every round it swings to a corner, each time another one. */
const ROUND = 5.5
const SWINGS_AT = 3.2
const CORNERS: readonly Vector[] = [
  [0.72, -0.62],
  [-0.72, 0.5],
  [-0.72, -0.62],
  [0.72, 0.5]
]
/** Seconds between two twitches of his ears at rest, and how long one lasts. */
const TWITCH_EVERY = [9, 17] as const
const TWITCH = 0.2
/** His clock starts over before the shader's sines lose their precision. */
const CLOCK_WRAPS = 600

export type Vector = readonly [number, number]

export interface RabbitMotion {
  /** Seconds he has been moving; it stands while he does. */
  clock: number
  gust: Vector
  /** With motion switched off his eyes are all that says Hermes works. */
  lit?: boolean
  /** Seconds until his ears twitch; below zero while they do. */
  rest: number
  speed: number
  /** Seconds since this work began. */
  working: number
}

const nextRest = (random: () => number) => TWITCH_EVERY[0] + (TWITCH_EVERY[1] - TWITCH_EVERY[0]) * random()

export const createMotion = (random = Math.random): RabbitMotion => ({
  clock: 0,
  gust: [0, 0],
  rest: nextRest(random),
  speed: 0,
  working: 0
})

export const windOf = (motion: RabbitMotion) => motion.speed / TOP_SPEED
export const eyesOf = (motion: RabbitMotion) => (motion.lit ? 1 : Math.min(1, motion.speed / EYES_LIT))
export const twitchOf = (motion: RabbitMotion) => (motion.speed === 0 && motion.rest < 0 ? 1 : 0)

/** Where the wind blows to at this moment of the work; nowhere sideways while it comes from the front. */
export const cornerAt = (working: number): Vector =>
  working % ROUND < SWINGS_AT ? [0, 0] : CORNERS[Math.floor(working / ROUND) % CORNERS.length]!

const towards = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-dt * rate))

export function advance(motion: RabbitMotion, dt: number, works: boolean, random = Math.random): void {
  const goal = works ? TOP_SPEED : 0

  motion.clock = (motion.clock + dt) % CLOCK_WRAPS
  motion.working = works ? motion.working + dt : 0
  motion.speed = towards(motion.speed, goal, works ? 2.6 : 3.6, dt)

  if (Math.abs(goal - motion.speed) < 0.4) {
    motion.speed = goal
  }

  const wind = windOf(motion)
  const [x, y] = works ? cornerAt(motion.working) : [0, 0]

  motion.gust = [towards(motion.gust[0], x * wind, 5, dt), towards(motion.gust[1], y * wind, 5, dt)]

  if (motion.speed > 0) {
    motion.rest = nextRest(random)

    return
  }

  motion.gust = [0, 0]
  motion.rest -= dt

  if (motion.rest < -TWITCH) {
    motion.rest = nextRest(random)
  }
}

/** Seconds he can be left alone: nothing about him changes before that. */
export const stillFor = (motion: RabbitMotion, works: boolean) =>
  works || motion.speed > 0 ? 0 : Math.max(0, motion.rest)
