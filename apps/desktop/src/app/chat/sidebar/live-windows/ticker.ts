/**
 * One loop moves the heights of every open row. The metal behind a row asks for this frame's step before it draws, so
 * frame and text never stand a frame apart, whichever of the two loops the browser calls first.
 */

type Mover = (dt: number) => boolean

/** After a long frame things go on a little slower instead of jumping. */
const LONGEST_FRAME_S = 0.032

const movers = new Set<Mover>()
let handle = 0
let last = 0

/** Moves everything on to `now`, in ms, once per frame. */
export function tick(now: number): void {
  // The two loops give the same moment in different units, so it is compared with some room.
  if (!movers.size || Math.abs(now - last) < 0.5) {
    return
  }

  const dt = last ? Math.min(LONGEST_FRAME_S, Math.max(0, now - last) / 1000) : 1 / 60
  last = now

  for (const mover of movers) {
    if (!mover(dt)) {
      movers.delete(mover)
    }
  }
}

function loop(now: number): void {
  handle = 0
  tick(now)

  if (movers.size) {
    handle = requestAnimationFrame(loop)
  } else {
    last = 0
  }
}

/** Calls `mover` every frame until it says it is still. */
export function move(mover: Mover): void {
  movers.add(mover)
  handle ||= requestAnimationFrame(loop)
}

export const stop = (mover: Mover): void => void movers.delete(mover)
