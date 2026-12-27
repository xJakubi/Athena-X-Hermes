import type { Paint, Rgba } from '../../metal/engine'
import { box, CORNER } from '../../metal/shapes'
import { clamp, lerp, smooth, Spring } from '../../metal/spring'

const DARK: Rgba = [0.075, 0.077, 0.09, 1]
/** A card that is out sits still; the ones after the first follow a little later. */
const STIFFNESS = [140, 118, 100]

/** The part of an element this needs; they all share the metal's own corner. */
export type Placed = Pick<HTMLElement, 'offsetHeight' | 'offsetLeft' | 'offsetTop' | 'offsetWidth' | 'style'>

export interface AskPlaces {
  bar: null | Placed
  /** Everything under the bar, as high as it wants to be. */
  found: null | Placed
  /** Takes the height the metal has made so far, so the page below is pushed and not thrown. */
  room: null | Placed
}

interface Plate {
  /** Flares up when its setting changes. */
  hit: number
  height: number
  out: Spring
  /** Its middle: a card that moves up the list takes its metal along. */
  y: null | Spring
}

export interface AskMetal {
  cards: Map<string, Placed>
  flash: (id: string) => void
  /** Draws one frame and says whether something still moves. */
  frame: (places: AskPlaces, paint: Paint) => boolean
  /** Keeps the room as it was while React has already put other cards in. */
  hold: (room: null | Placed) => void
}

/** One piece of metal: the bar, and the settings that melt out of its lower edge and sink back into it. */
export function createAskMetal(): AskMetal {
  const cards = new Map<string, Placed>()
  const plates = new Map<string, Plate>()
  const room = new Spring(0, 190, 24)
  let started = false

  return {
    cards,
    flash: id => {
      const plate = plates.get(id)

      if (plate) {
        plate.hit = 1
      }
    },
    hold: space => {
      if (started && space) {
        space.style.height = `${Math.max(0, room.value).toFixed(1)}px`
      }
    },
    frame: ({ bar, found, room: space }, { draw, dt }) => {
      if (!bar || !found || !space) {
        return false
      }

      // All reading comes before all writing, so the page is laid out once per frame at most.
      const barX = bar.offsetLeft + bar.offsetWidth / 2
      const barY = bar.offsetTop + bar.offsetHeight / 2
      const half = bar.offsetWidth / 2
      const barHeight = bar.offsetHeight
      const wanted = found.offsetHeight

      const spots = [...cards].map(([id, card]) => ({
        card,
        height: card.offsetHeight,
        id,
        y: card.offsetTop + card.offsetHeight / 2
      }))

      spots.sort((a, b) => a.y - b.y)
      room.to = wanted

      if (!started) {
        room.set(wanted)
        started = true
      }

      room.step(dt)

      let moving = !room.resting

      for (const plate of plates.values()) {
        plate.out.to = 0
      }

      spots.forEach(({ height, id, y }, rank) => {
        let plate = plates.get(id)

        if (!plate) {
          plate = { height, hit: 0, out: new Spring(0, STIFFNESS[rank] ?? 100, 14), y: null }
          plates.set(id, plate)
        }

        plate.height = height
        plate.out.to = 1
        plate.y ??= new Spring(y, 210, 22)
        plate.y.to = y
      })

      const shapes = [box(barX, barY, half, barHeight / 2, { k: 1, lit: 0.3, rim: 3 })]

      for (const [id, plate] of plates) {
        const out = plate.out.step(dt)
        const y = plate.y?.step(dt) ?? barY

        plate.hit = Number.isFinite(dt) ? Math.max(0, plate.hit - dt * 2.2) : 0

        if (plate.out.to === 0 && out < 0.02) {
          plates.delete(id)

          continue
        }

        moving ||= !plate.out.resting || !(plate.y?.resting ?? true) || plate.hit > 0

        if (out > 0.02) {
          shapes.push(
            box(barX, lerp(barY, y, out), half * (0.3 + 0.7 * out), (plate.height / 2) * clamp(out), {
              k: 40 * (1 - clamp(out)) + 1,
              lit: 0.5 - out * 0.3 + plate.hit * 0.7,
              r: CORNER,
              rim: 3
            })
          )
        }
      }

      draw(shapes, { face: DARK })
      space.style.height = `${Math.max(0, room.value).toFixed(1)}px`

      for (const { card, id, y } of spots) {
        const plate = plates.get(id)

        card.style.opacity = smooth(0.5, 0.95, plate?.out.value ?? 0).toFixed(3)
        card.style.transform = `translateY(${((plate?.y?.value ?? y) - y).toFixed(1)}px)`
      }

      return moving
    }
  }
}
