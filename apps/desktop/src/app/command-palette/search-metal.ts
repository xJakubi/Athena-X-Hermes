import type { Paint, Rgba } from '../metal/engine'
import { ball, box, CORNER } from '../metal/shapes'
import { clamp, smooth, Spring } from '../metal/spring'

const PANEL: Rgba = [0.06, 0.062, 0.073, 1]
const SLAB: Rgba = [0.12, 0.15, 0.21, 1]
/** One bulge for about this many pixels of the free edge, however tall the window is. */
const BULGE_EVERY = 190
/** How long the edge keeps flowing after something happened, before it comes to rest and costs nothing. */
const FLOW_S = 6
/** A row further off than this is reached from here: flying past a hundred rows would only be a smear. */
const LEAP = 420

type Styled = Pick<HTMLElement, 'style'>

export interface Pour {
  /** Draws one frame of the panel, takes the text along, and says whether something still moves. */
  frame: (open: boolean, body: null | Styled, paint: Paint) => boolean
  reset: () => void
  /** Something was typed or opened: the edge flows again. */
  stir: () => void
}

/** The panel: metal that pours in from the left edge of the window, with an edge that bulges to the right. */
export function createPour(): Pour {
  // Nine tenths of the way after 130 ms; the rest is the swing.
  const out = new Spring(0, 400, 28)
  let flow = 0
  let pace = 1
  let left = FLOW_S

  return {
    frame: (open, body, { draw, dt, height, width }) => {
      out.to = open ? 1 : 0

      const share = out.step(dt)
      const reach = Math.max(0, width * share)

      if (Number.isFinite(dt)) {
        left = Math.max(0, left - dt)
        pace += ((left > 0 ? 1 : 0) - pace) * Math.min(1, dt * 3)
        pace = left === 0 && pace < 0.02 ? 0 : pace
        flow += dt * pace
      }

      if (body) {
        body.style.transform = `translateX(${(width * (share - 1)).toFixed(1)}px)`
      }

      if (share > 0.01) {
        const bulges = Math.max(3, Math.round(height / BULGE_EVERY))
        const grown = smooth(0, 0.15, share)

        draw(
          [
            box(reach / 2 - 12, height / 2, reach / 2 + 12, height / 2 + 14, {
              k: 8,
              lit: 0.2 + Math.min(0.8, Math.abs(out.speed) * 0.2),
              r: 3,
              rim: 4
            }),
            ...Array.from({ length: bulges }, (_, index) =>
              ball(
                reach - 4,
                (height * (index + 0.5)) / bulges + Math.sin(flow * 1.4 + index * 2) * 26,
                (13 + 5 * Math.sin(flow * 1.9 + index)) * grown,
                { k: 40, rim: 6, sy: 2.4 }
              )
            )
          ],
          { face: PANEL }
        )
      }

      return !out.resting || (open && pace > 0)
    },
    reset: () => {
      out.set(0)
      flow = 0
      pace = 1
      left = FLOW_S
    },
    stir: () => {
      left = FLOW_S
    }
  }
}

export interface Slab {
  frame: (row: null | Pick<HTMLElement, 'offsetHeight' | 'offsetTop'>, host: null | Styled, paint: Paint) => boolean
}

/** The piece of metal under the chosen row. It lives in the list and scrolls with it; only its way there is a spring. */
export function createSlab(): Slab {
  const y = new Spring(0, 280, 22)
  const tall = new Spring(0, 280, 26)
  const shown = new Spring(0, 260, 32)

  return {
    frame: (row, host, { draw, dt, height, width }) => {
      if (row) {
        const middle = row.offsetTop + row.offsetHeight / 2

        if (shown.value < 0.02) {
          y.set(middle)
          tall.set(row.offsetHeight)
        }

        y.to = middle
        tall.to = row.offsetHeight
        y.value = clamp(y.value, middle - LEAP, middle + LEAP)
      }

      shown.to = row ? 1 : 0
      y.step(dt)
      tall.step(dt)
      shown.step(dt)

      if (host) {
        host.style.transform = `translateY(${(y.value - height / 2).toFixed(1)}px)`
      }

      if (shown.value > 0.01) {
        draw(
          [
            box(width / 2, height / 2, width / 2, tall.value / 2, {
              lit: 0.45 + Math.min(0.5, Math.abs(y.speed) / 2400),
              r: CORNER,
              rim: 2.6
            })
          ],
          { alpha: clamp(shown.value), face: SLAB }
        )
      }

      return !y.resting || !tall.resting || !shown.resting
    }
  }
}
