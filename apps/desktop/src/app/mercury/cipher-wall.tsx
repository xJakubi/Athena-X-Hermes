import { useCallback, useState } from 'react'

import type { Paint } from '@/app/metal/engine'
import { MetalSurface } from '@/app/metal/metal-surface'

import { createCipher, feedCipher, wrapCipher } from './cipher'
import { signPen } from './sign-sheet'
import { MONO, rainSign } from './signs'

const CELL_PX = 10
const ROW_PX = 19
const MARGIN_CELLS = 3
const TOP_ROWS = 2
const LIGHT = '110, 168, 255'

interface Wall {
  cells: { drift: number; sign: string }[]
  columns: number
  heat: number
  /** Where each column's own rain is, in rows, and how fast it falls. */
  rain: { row: number; speed: number }[]
  thought: string
}

const createWall = (): Wall => ({ cells: [], columns: 0, heat: 0, rain: [], thought: '' })

function fill(wall: Wall, columns: number, rows: number): void {
  if (wall.columns === columns && wall.cells.length === columns * rows) {
    return
  }

  wall.columns = columns
  wall.cells = Array.from({ length: columns * rows }, () => ({ drift: Math.random(), sign: rainSign() }))
  wall.rain = Array.from({ length: columns }, () => ({
    row: Math.random() * rows * 2 - rows,
    speed: 5 + Math.random() * 11
  }))
}

/**
 * The model's thinking as a wall of falling signs, in which the sentence it is on locks into place. The wall falls
 * faster while words come in and calms down when they stop, so it shows the model's own pace.
 */
export function CipherWall({ active, thought }: { active: boolean; thought: string }) {
  const [cipher] = useState(createCipher)
  const [wall] = useState(createWall)

  const paint = useCallback(
    ({ dt, height, ink, time, width }: Paint) => {
      const columns = Math.floor(width / CELL_PX)
      const rows = Math.floor(height / ROW_PX)

      if (columns < 8 || rows < 2) {
        return true
      }

      fill(wall, columns, rows)
      feedCipher(cipher, thought, time)

      if (thought !== wall.thought) {
        wall.heat = Math.min(1, wall.heat + 0.4)
        wall.thought = thought
      }

      const step = Number.isFinite(dt) ? dt : 0
      wall.heat = Math.max(0, wall.heat - step * 0.9)

      for (const drop of wall.rain) {
        drop.row += drop.speed * step * (0.35 + wall.heat * 1.3)

        if (drop.row > rows + 9) {
          drop.row = -Math.random() * rows
        }
      }

      const lines = wrapCipher(cipher.text, columns - MARGIN_CELLS * 2)
      const shown = lines.slice(-Math.max(1, rows - TOP_ROWS - 1))
      const settled = !Number.isFinite(dt)

      ink((context, ratio) => {
        const dim = signPen(context, ratio, `rgb(${LIGHT})`)
        const bright = signPen(context, ratio, 'rgb(220, 234, 255)')
        const turns = 0.02 + wall.heat * 0.06

        for (let row = 0; row < rows; row += 1) {
          const line = shown[row - TOP_ROWS]
          const y = (row + 0.5) * ROW_PX

          for (let column = 0; column < columns; column += 1) {
            const at = column - MARGIN_CELLS
            const letter = line && at >= 0 && at < line.text.length && line.text[at] !== ' '

            // Known letters are written below, all with one font.
            if (letter && (settled || time > cipher.births[line.from + at]!)) {
              continue
            }

            const cell = wall.cells[row * columns + column]!

            if (Math.random() < turns) {
              cell.sign = rainSign()
            }

            const behind = wall.rain[column]!.row - row
            const trail = behind >= 0 && behind < 9 ? 1 - behind / 9 : 0
            // Around the sentence the rain steps back, so it is always the easiest thing to read.
            const quiet = line && at >= -1 && at <= line.text.length ? 0.35 : 1
            const alpha = letter ? 0.75 : (0.05 + cell.drift * 0.05 + trail * 0.42) * quiet
            const x = (column + 0.5) * CELL_PX

            if (trail > 0.9 && quiet === 1) {
              bright(cell.sign, x, y, alpha + 0.3)
            } else {
              dim(cell.sign, x, y, alpha)
            }
          }
        }

        context.globalAlpha = 1
        context.font = `500 14px ${MONO}`
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillStyle = '#e9edf6'

        shown.forEach((line, index) => {
          const y = (index + TOP_ROWS + 0.5) * ROW_PX

          for (let at = 0; at < line.text.length && index + TOP_ROWS < rows; at += 1) {
            const char = line.text[at]!
            const age = time - cipher.births[line.from + at]!

            if (char === ' ' || !(settled || age > 0)) {
              continue
            }

            const x = (at + MARGIN_CELLS + 0.5) * CELL_PX
            const flash = settled ? 0 : 1 - age / 0.4

            if (flash > 0) {
              context.fillStyle = '#ffffff'
              context.shadowColor = `rgba(${LIGHT}, ${flash})`
              context.shadowBlur = flash * 12
              context.fillText(char, x, y)
              context.shadowBlur = 0
              context.fillStyle = '#e9edf6'
            } else {
              context.fillText(char, x, y)
            }
          }
        })
      })

      return active
    },
    [active, cipher, thought, wall]
  )

  return (
    <div className="cipher-wall">
      <MetalSurface pad={0} painter={paint} />
    </div>
  )
}
