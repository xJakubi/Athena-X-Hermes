import { clamp, Spring } from '@/app/metal/spring'

/** One picture taking the place of the last one behind the glass. */
const TURN_S = 1.7
/** The finished picture shows through the frost for a moment before the frost goes. */
const REST_S = 0.55
const CLEAR_S = 2

/** How clear the glass gets with this many pictures behind it. Never all the way: only the finished one clears it. */
const openAfter = (count: number): number => (count ? Math.min(0.85, 0.4 + count * 0.2) : 0)

/** The state of a frosted pane. Only what really arrives moves it on; until then lights wander behind it. */
export class Frost {
  /** 0 to 1: the frost melts off the finished picture. */
  clear = 0
  count = 0
  /** The finished picture has arrived. */
  finished = false
  readonly open = new Spring(0, 30, 11)
  time = Math.random() * 40
  /** How much the light follows the pointer. */
  readonly touch = new Spring(0, 60, 14)
  /** 0 to 1: the newest picture takes over from the one before, or from the lights. */
  turn = 0
  private since = 0

  /** A preview, or the finished picture. False once the finished one is there: a late preview has nothing to say. */
  arrive(last: boolean): boolean {
    if (this.finished) {
      return false
    }

    this.count += 1
    this.finished = last
    this.since = 0
    this.turn = 0
    this.open.to = last ? 1 : openAfter(this.count)

    return true
  }

  /** A step of Infinity (reduced motion) goes straight to where everything ends. */
  step(dt: number): void {
    this.open.step(dt)
    this.touch.step(dt)

    if (Number.isFinite(dt)) {
      this.time += dt
    }

    if (!this.count) {
      return
    }

    this.since += dt
    this.turn = clamp(this.since / TURN_S)
    this.clear = this.finished ? clamp((this.since - REST_S) / CLEAR_S) : 0
  }

  get over(): boolean {
    return this.clear >= 1
  }

  /** Whether there was a picture before the newest one. */
  get was(): number {
    return this.count > 1 ? 1 : 0
  }
}
