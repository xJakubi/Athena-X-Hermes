/** How he gets from place to place. Lengths are CSS pixels, a point is where his feet are. */
export interface Point {
  x: number
  y: number
}

export type Gait = 'jet' | 'leap' | 'stand' | 'thrown' | 'walk'

export interface Walker {
  at: Point
  dir: -1 | 0 | 1
  gait: Gait
  /** Degrees he has tumbled; only a thrown robot tumbles. */
  tumble: number
}

export interface Travel {
  /** Set off. Walks on the same ledge if the way is clear, hops to a near one, flies to a far one. */
  go: (to: Point, clear: boolean) => void
  put: (at: Point) => void
  /** Returns true on the frame he arrives. */
  step: (dt: number, room: { floor: number; left: number; right: number }) => boolean
  throwAt: (speed: Point) => void
  walker: Walker
}

const GRAVITY = 2600
const SPEED_UP = 420
const BOUNCE_WALL = 0.55
const BOUNCE_FLOOR = 0.36

const smooth = (k: number) => k * k * k * (k * (6 * k - 15) + 10)
const mix = (from: number, to: number, k: number) => from + (to - from) * k

export function createTravel(height: () => number): Travel {
  const walker: Walker = { at: { x: 0, y: 0 }, dir: 0, gait: 'stand', tumble: 0 }
  let from: Point = { x: 0, y: 0 }
  let to: Point = { x: 0, y: 0 }
  let speed: Point = { x: 0, y: 0 }
  let since = 0
  let lasts = 1

  const arrive = () => {
    walker.at = { ...to }
    walker.dir = 0
    walker.gait = 'stand'
    walker.tumble = 0

    return true
  }

  const walk = (dt: number) => {
    const left = Math.abs(to.x - walker.at.x)
    const top = height() * 0.75

    // Picks up speed, and slows in time to stop on the spot.
    speed.x = Math.min(top, speed.x + SPEED_UP * dt, Math.sqrt(2 * SPEED_UP * left) + 6)
    walker.at.x += walker.dir * Math.min(left, speed.x * dt)

    return Math.abs(to.x - walker.at.x) < 0.5 && arrive()
  }

  const fly = () => {
    const k = Math.min(1, since / lasts)

    if (walker.gait === 'leap') {
      const arc = Math.max(26, height() * 0.32, (from.y - to.y) * 0.4)
      walker.at = { x: mix(from.x, to.x, k), y: mix(from.y, to.y, k) - arc * 4 * k * (1 - k) }
    } else {
      // Up before across when he climbs, across before down when he descends, so he curves round things.
      const lead = smooth(Math.min(1, k * 1.25))
      const trail = smooth(Math.max(0, k * 1.25 - 0.25))
      const climbs = to.y < from.y
      const lift = Math.sin(Math.PI * k) * height() * 0.12

      walker.at = {
        x: mix(from.x, to.x, climbs ? trail : lead),
        y: mix(from.y, to.y, climbs ? lead : trail) - lift
      }
    }

    return k >= 1 && arrive()
  }

  const tumble = (dt: number, { floor, left, right }: { floor: number; left: number; right: number }) => {
    speed.y += GRAVITY * dt
    walker.at.x += speed.x * dt
    walker.at.y += speed.y * dt
    walker.tumble += speed.x * dt * 0.45

    if (walker.at.x < left || walker.at.x > right) {
      walker.at.x = Math.min(right, Math.max(left, walker.at.x))
      speed.x *= -BOUNCE_WALL
    }

    if (walker.at.y >= floor && speed.y > 0) {
      walker.at.y = floor
      speed = { x: speed.x * 0.6, y: -speed.y * BOUNCE_FLOOR }
      walker.tumble *= 0.4

      if (Math.abs(speed.y) < 170) {
        to = { ...walker.at }

        return arrive()
      }
    }

    return false
  }

  return {
    go: (target, clear) => {
      const dx = target.x - walker.at.x
      const dy = target.y - walker.at.y
      const distance = Math.hypot(dx, dy)

      if (distance < 1) {
        return
      }

      from = { ...walker.at }
      to = { ...target }
      since = 0
      speed = { x: 0, y: 0 }
      walker.dir = Math.abs(dx) < 4 ? 0 : dx > 0 ? 1 : -1

      if (Math.abs(dy) < 3 && clear && walker.dir !== 0) {
        walker.gait = 'walk'
        to.y = walker.at.y = target.y
      } else if (Math.abs(dy) < 170 && Math.abs(dx) < 260) {
        walker.gait = 'leap'
        lasts = 0.42 + distance / 1100
      } else {
        walker.gait = 'jet'
        lasts = Math.min(1.9, Math.max(0.8, distance / 700))
      }
    },
    put: at => {
      walker.at = { ...at }
      walker.dir = 0
      walker.gait = 'stand'
      walker.tumble = 0
    },
    step: (dt, room) => {
      since += dt

      switch (walker.gait) {
        case 'stand':
          return false

        case 'thrown':
          return tumble(dt, room)

        case 'walk':
          return walk(dt)

        default:
          return fly()
      }
    },
    throwAt: hurled => {
      speed = { ...hurled }
      walker.dir = hurled.x < 0 ? -1 : 1
      walker.gait = 'thrown'
    },
    walker
  }
}
