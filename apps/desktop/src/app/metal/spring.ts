export const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value))
export const lerp = (from: number, to: number, share: number): number => from + (to - from) * share

export const smooth = (from: number, to: number, value: number): number => {
  const share = clamp((value - from) / (to - from))

  return share * share * (3 - 2 * share)
}

export const easeOut = (share: number): number => 1 - (1 - clamp(share)) ** 3

/** Longest step the motion is worked out in: larger ones make stiff springs explode. */
const STEP_S = 0.008

/** A damped spring on one number. A step of Infinity (reduced motion) goes straight to the goal. */
export class Spring {
  speed = 0
  to: number

  constructor(
    public value = 0,
    public stiffness = 170,
    public damping = 18
  ) {
    this.to = value
  }

  step(dt: number): number {
    if (!Number.isFinite(dt)) {
      return this.set(this.to)
    }

    const steps = Math.max(1, Math.ceil(dt / STEP_S))
    const part = dt / steps

    for (let index = 0; index < steps; index += 1) {
      this.speed += ((this.to - this.value) * this.stiffness - this.speed * this.damping) * part
      this.value += this.speed * part
    }

    if (this.resting) {
      this.set(this.to)
    }

    return this.value
  }

  set(value: number): number {
    this.value = value
    this.to = value
    this.speed = 0

    return value
  }

  /** Nothing left to see: too close and too slow to move a pixel. */
  get resting(): boolean {
    const near = Math.max(0.0008, Math.abs(this.to) * 0.0004)

    return Math.abs(this.to - this.value) < near && Math.abs(this.speed) < near * 12
  }
}
