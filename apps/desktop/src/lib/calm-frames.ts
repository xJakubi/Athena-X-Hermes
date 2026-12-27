/** What moves only a little need not follow a fast screen all the way, but it never drops under 60 frames a second. */
const LONGEST_S = 0.0168

/**
 * Says for each frame whether to draw it: every one on a 60 Hz screen, every second one at 120 or 175 Hz.
 * `now` is in seconds.
 */
export function calmFrames(): (now: number) => boolean {
  let drawn = 0
  let last = 0
  let apart = LONGEST_S

  return now => {
    const gap = now - last
    last = now

    // The shortest gap seen lately is the screen's own rhythm; a hiccup is not.
    apart = Math.min(gap > 0 ? gap : apart, apart * 1.02)

    if (now - drawn + apart < LONGEST_S) {
      return false
    }

    drawn = now

    return true
  }
}
