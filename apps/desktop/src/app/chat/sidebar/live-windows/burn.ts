/**
 * The light line of a window burns down like a fuse and every real event feeds it, so its length says how lately and
 * how much something happened. The browser's compositor runs it: a line that burns costs no frame of ours.
 */

/** From full to dark without a single event, in seconds. */
export const BURN_S = 9
const RISE_MS = 220

export class Burn {
  private from = 0
  private since = 0

  level(now: number): number {
    return Math.max(0, this.from - (now - this.since) / 1000 / BURN_S)
  }

  /** Feeds it and gives the level it now burns down from. */
  feed(amount: number, now: number): number {
    this.from = Math.min(1, this.level(now) + amount)
    this.since = now

    return this.from
  }
}

/** Shows a level on the line, burning down from there; with motion off it just stands there. */
export function showBurn(line: HTMLElement, before: number, level: number, still: boolean): void {
  line.style.transform = `scaleX(${still ? level : 0})`

  if (still || typeof line.animate !== 'function') {
    return
  }

  const lasts = Math.max(RISE_MS * 2, level * BURN_S * 1000)

  for (const running of line.getAnimations()) {
    running.cancel()
  }

  line.animate(
    [
      { transform: `scaleX(${before})` },
      { offset: RISE_MS / lasts, transform: `scaleX(${level})` },
      { transform: 'scaleX(0)' }
    ],
    { duration: lasts }
  )
}
