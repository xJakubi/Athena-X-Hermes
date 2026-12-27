import type { Point } from './travel'

/** His body under the user's hand: stroked, poked, picked up, thrown. */
export interface Touch {
  /** Set while he hangs from the pointer. */
  grip: null | { at: Point; speed: Point }
  /** Fast changes of direction while held. */
  shakes: number
  stroking: boolean
}

export interface TouchEvents {
  onGrab: () => void
  onPoke: (times: number) => void
  onRelease: (grip: { at: Point; speed: Point }, shakes: number) => void
}

const DRAG_AFTER = 5
const STROKES = 22
/** Clicks closer together than this count as pestering. */
const PESTER_MS = 900

export function watchTouch(hit: HTMLElement, { onGrab, onPoke, onRelease }: TouchEvents, signal: AbortSignal): Touch {
  const touch: Touch = { grip: null, shakes: 0, stroking: false }
  let down: null | Point = null
  let strokes = 0
  let pokes = 0
  let pokedAt = 0
  let movedAt = 0
  let heading = 0

  const drag = (event: PointerEvent) => {
    const { grip } = touch
    const seconds = Math.max(0.004, (event.timeStamp - movedAt) / 1000)
    movedAt = event.timeStamp

    if (!grip) {
      return
    }

    const keep = Math.exp(-seconds * 28)
    const vx = (event.clientX - grip.at.x) / seconds
    const vy = (event.clientY - grip.at.y) / seconds

    grip.speed = { x: grip.speed.x * keep + vx * (1 - keep), y: grip.speed.y * keep + vy * (1 - keep) }
    grip.at = { x: event.clientX, y: event.clientY }

    if (Math.abs(grip.speed.x) > 700 && Math.sign(grip.speed.x) !== heading) {
      heading = Math.sign(grip.speed.x)
      touch.shakes += 1
    }
  }

  hit.addEventListener(
    'pointerdown',
    event => {
      if (event.button === 0) {
        down = { x: event.clientX, y: event.clientY }
        movedAt = event.timeStamp
        hit.setPointerCapture(event.pointerId)
        // Keeps the caret in the message box: he is never what the user is writing in.
        event.preventDefault()
      }
    },
    { signal }
  )

  hit.addEventListener(
    'pointermove',
    event => {
      if (down && !touch.grip && Math.hypot(event.clientX - down.x, event.clientY - down.y) > DRAG_AFTER) {
        touch.grip = { at: { x: event.clientX, y: event.clientY }, speed: { x: 0, y: 0 } }
        touch.shakes = 0
        touch.stroking = false
        heading = 0
        onGrab()
      }

      drag(event)

      if (!down && Math.abs(event.movementX) + Math.abs(event.movementY) > 1) {
        strokes += 1
        touch.stroking = strokes > STROKES
      }
    },
    { signal }
  )

  const release = (event: PointerEvent) => {
    const { grip } = touch

    if (grip) {
      touch.grip = null
      // Held still before letting go is putting him down, not throwing him.
      onRelease(event.timeStamp - movedAt > 120 ? { ...grip, speed: { x: 0, y: 0 } } : grip, touch.shakes)
    } else if (down && event.type === 'pointerup') {
      pokes = event.timeStamp - pokedAt < PESTER_MS ? pokes + 1 : 1
      pokedAt = event.timeStamp
      onPoke(pokes)
    }

    down = null
  }

  hit.addEventListener('pointerup', release, { signal })
  hit.addEventListener('pointercancel', release, { signal })
  hit.addEventListener(
    'pointerleave',
    () => {
      strokes = 0
      touch.stroking = false
    },
    { signal }
  )

  return touch
}
