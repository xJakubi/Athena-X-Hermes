import { type RefObject, useState } from 'react'

import { type DrawOptions, ICE, type Painter, type Rgb, type Rgba } from '@/app/metal/engine'
import { type MetalHandle, MetalSurface } from '@/app/metal/metal-surface'
import { box } from '@/app/metal/shapes'

import { batchesOf, delayOf, follow, GAP, Plate, plateAt, type PlateDay, plateGrid } from './plates'

const PAD = 24
/** What the metal mirrors from below where Hermes is not in it: grey, so that blue always means Hermes. */
const STEEL: Rgb = [0.5, 0.52, 0.57]
const DARK: Rgba = [0.05, 0.053, 0.062, 1]

/** By `Plate.finish`: the busier the day, the brighter and the more liquid its metal. */
const FINISHES: readonly DrawOptions[] = [
  { alpha: 0.6, face: DARK, ice: STEEL },
  { alpha: 0.36, ice: STEEL, liquid: 0.12 },
  { alpha: 0.58, ice: STEEL, liquid: 0.25 },
  { alpha: 0.8, ice: STEEL, liquid: 0.4 },
  { ice: STEEL, liquid: 0.55 },
  { face: DARK }
]

/** A light under a plate, drawn once and laid into every plate Hermes was used on. */
let glow: OffscreenCanvas | undefined

function glowSprite(): OffscreenCanvas {
  if (!glow) {
    const size = 72
    glow = new OffscreenCanvas(size, size)
    const context = glow.getContext('2d')!
    const light = context.createRadialGradient(size / 2, size * 0.62, 0, size / 2, size * 0.62, size * 0.72)
    light.addColorStop(0, 'rgb(200 223 255)')
    light.addColorStop(0.25, 'rgb(125 178 255)')
    light.addColorStop(0.6, 'rgb(70 125 235 / 0.85)')
    light.addColorStop(1, 'rgb(40 90 200 / 0.25)')
    context.fillStyle = light
    context.roundRect(2, 2, size - 4, size - 4, size / 9)
    context.fill()
  }

  return glow
}

interface Board {
  age: number
  /** The plates at rest, as last drawn. Only what moves is drawn anew over it, so the rest of the year stands still. */
  base: null | OffscreenCanvas
  /** The size `base` was taken at. */
  fits: string
  plates: Plate[]
  /** Plates that moved since `base` was taken. */
  loose: Set<Plate>
}

interface ActivityPlatesProps {
  columns: number
  days: readonly PlateDay[]
  handle: RefObject<MetalHandle | null>
  hidden: { github?: boolean; hermes?: boolean }
  /** Index of the day under the pointer. */
  over: RefObject<number>
}

/** The year as plates of metal. They rise in a wave, the one under the pointer lifts, and then nothing is drawn. */
export function ActivityPlates({ columns, days, handle, hidden, over }: ActivityPlatesProps) {
  const [board] = useState<Board>(() => ({ age: 0, base: null, fits: '', loose: new Set(), plates: [] }))

  const paint: Painter = ({ draw, dt, height, ink, width }) => {
    const grid = plateGrid(width, height, columns)
    const scale = grid.cell / 16
    const fits = [width, height, window.devicePixelRatio].join()
    const { loose } = board

    if (board.plates.length !== days.length) {
      board.plates = days.map(day => new Plate(day.column, day.row))
      board.fits = ''
    }

    if (board.fits !== fits) {
      board.base = null
      board.fits = fits
      loose.clear()
    }

    board.age += dt

    const { plates } = board
    const hot = plates[over.current]
    let moving = false
    let lifted = false

    plates.forEach((plate, index) => {
      const day = days[index]!

      plate.rise.to = board.age >= delayOf(plate) ? 1 : 0
      plate.silver.to = hidden.github ? 0 : day.silver / 4
      plate.light.to = hidden.hermes ? 0 : day.light / 4
      plate.lift.to = hot ? follow(plate.column - hot.column, plate.row - hot.row) : 0

      const moves = plate.step(dt)

      if (moves || plate.lift.value) {
        loose.add(plate)
      }

      moving ||= moves || !plate.rise.to
      lifted ||= plate.lift.value !== 0
    })

    // How far up a plate stands. At rest that is less than the gap, so it never reaches the one above it.
    const up = (plate: Plate) =>
      (plate.busy * (GAP - 0.4) * Math.min(1, scale) + plate.lift.value * 4.5 * scale) * plate.rise.value

    const halfOf = ({ lift, rise }: Plate) => (grid.cell / 2) * Math.min(1.12, rise.value) + lift.value * 0.9 * scale

    const shapeOf = (plate: Plate) => {
      const { x, y } = plateAt(grid, plate)
      const half = halfOf(plate)
      const solid = plate.finish % 5 > 0

      const shape = box(x, y - up(plate), half, half, {
        lit: Math.max(0, plate.lift.value) * 1.35 + plate.light.value * (solid ? 0.35 : 0.5),
        r: 1.8 * scale,
        rim: (solid ? 4 : 1.1) * scale
      })

      // Metal all through, where a box otherwise is a dark window with a rim.
      return solid ? { ...shape, c: [0, 0, 0, 2] as const } : shape
    }

    const paintPlates = (batch: readonly Plate[], lift: number) =>
      draw(batch.map(shapeOf), {
        ...FINISHES[batch[0]!.finish],
        ...(lift ? { alpha: 1, ice: ICE, pad: PAD } : { pad: 1 }),
        halo: lift * 1.5,
        scale: 5 / scale
      })

    const drawn = (board.base ? [...loose] : plates).filter(plate => plate.rise.value > 0.02)

    // The lifted ones lie over the others, the highest last.
    for (const batch of batchesOf(drawn.filter(plate => plate.lift.value <= 0.02))) {
      paintPlates(batch, 0)
    }

    for (const plate of drawn.filter(({ lift }) => lift.value > 0.02).sort((a, b) => a.lift.value - b.lift.value)) {
      paintPlates([plate], plate.lift.value)
    }

    ink(context => {
      const lay = (x: number, y: number, size: number, alpha: number, mode: GlobalCompositeOperation) => {
        context.globalAlpha = Math.min(1, alpha)
        context.globalCompositeOperation = mode
        context.drawImage(glowSprite(), x - size / 2, y - size / 2, size, size)
      }

      for (const plate of drawn) {
        const light = plate.light.value * plate.rise.value
        const silver = plate.silver.value

        if (light > 0.02) {
          const { x, y } = plateAt(grid, plate)
          const size = halfOf(plate) * 2 - 1.6 * scale

          // First the metal takes the colour and keeps its streaks, then the light fills what is dark.
          lay(x, y - up(plate), size, silver && 0.5 + light, 'color')
          lay(x, y - up(plate), size, (0.25 + 0.75 * light) * (1 - silver / 2), 'screen')
        }
      }
    })

    ink(context => {
      const { canvas } = context

      if (board.base) {
        // Everything that did not move, behind what did.
        context.beginPath()
        context.rect(-PAD, -PAD, width + PAD * 2, height + PAD * 2)

        for (const { column, row } of loose) {
          const { x, y } = plateAt(grid, { column, row })
          context.rect(x - grid.pitch / 2, y - grid.pitch / 2 - GAP / 2, grid.pitch, grid.pitch)
        }

        context.clip('evenodd')
        context.setTransform(1, 0, 0, 1, 0, 0)
        context.globalCompositeOperation = 'destination-over'
        context.drawImage(board.base, 0, 0)
      }

      if (!moving && !lifted && (loose.size || !board.base)) {
        board.base = new OffscreenCanvas(canvas.width, canvas.height)
        board.base.getContext('2d')?.drawImage(canvas, 0, 0)
        loose.clear()
      }
    })

    return moving
  }

  return <MetalSurface className="activity-plates" handle={handle} pad={PAD} painter={paint} />
}
