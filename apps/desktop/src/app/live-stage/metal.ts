import { CORNER } from '../metal/shapes'

import type { Place } from './places'
import { PLACE_ORDER } from './places'

/**
 * The message box as liquid metal. While work goes on, every subagent and tool is a drop of it: the drop
 * tears off the box, flies to the place of its work, opens there into a window, and falls back in when it is done.
 *
 * Pure and framework-free, in CSS pixels of the canvas. Nothing here invents activity: drops come and go with what is
 * really running, and events raise their heat.
 */

export type Fate = 'done' | 'failed' | 'working'

export interface Drop {
  born: number
  /** How strongly it melts into what it touches, in pixels. */
  blend: number
  endedAt: number
  fate: Fate
  heat: number
  hh: number
  home: { hh: number; hw: number; open: boolean; x: number; y: number }
  hw: number
  id: string
  /** 0 a ball, 1 a window with something written in it. */
  opened: number
  rim: number
  vhh: number
  vhw: number
  vx: number
  vy: number
  x: number
  y: number
}

export interface Column {
  count: number
  place: Place
  width: number
  x: number
  /** Where its first window begins. */
  y: number
}

export interface Metal {
  /** Folded small, there is no room for windows: every drop is a bead in this row. */
  row: null | { width: number; x: number; y: number }
  box: { hh: number; hw: number; x: number; y: number }
  clock: number
  columns: Column[]
  drops: Drop[]
  /** 0 to 1: how far the box glows ember instead of ice. */
  ember: number
  emberTarget: number
  flash: number
  height: number
  /** 0 to 1 along the line under the box: how many of the subagents are done. */
  line: number
  lineTarget: number
  /** Where places may begin, below the header. */
  top: number
  width: number
}

/** The shader's arrays are this long; drops past that are counted, not drawn. */
export const MAX_DROPS = 48

const PLACE_TITLE = 24
const NECK = 34
const GAP = 10
const TALLEST = 72
const TALL = 47
const LOW = 25
const BALL = 11
/** A bead in the row. */
const SMALL = 7
const EDGE = 8
const STEP = 1 / 120

export function createMetal(): Metal {
  return {
    row: null,
    box: { hh: 26, hw: 400, x: 410, y: 340 },
    clock: 0,
    columns: [],
    drops: [],
    ember: 0,
    emberTarget: 0,
    flash: 0,
    height: 380,
    line: 0,
    lineTarget: 0,
    top: 40,
    width: 820
  }
}

export const boxTop = ({ box }: Pick<Metal, 'box'>) => box.y - box.hh

/** Something happened: to one drop, or to the box. */
export function pulse(metal: Metal, id: null | string, amount: number): void {
  const drop = id === null ? undefined : metal.drops.find(item => item.id === id)

  if (drop) {
    drop.heat = Math.min(1, drop.heat + amount)
  } else if (id === null) {
    metal.flash = Math.min(1, metal.flash + amount * 0.35)
  }
}

export interface Placed {
  fate: Fate
  id: string
  place: Place
  /** It has more to show than two lines. */
  tall?: boolean
  touched: number
}

/** The windows of one place: side by side while they stay wide enough to read, as tall as all of them can be. Too many
 *  for that, and the busiest are open and the rest are beads. */
function arrange(
  count: number,
  width: number,
  space: number,
  tall: boolean
): { across: number; hh: number; open: number } {
  const most = Math.max(1, Math.floor(width / 190))
  const easy = Math.min(count, Math.max(1, Math.floor(width / 290)))

  for (const hh of tall ? [TALLEST, TALL, LOW] : [LOW]) {
    const rows = Math.floor((space + GAP) / (hh * 2 + GAP))

    for (let across = easy; across <= most; across += 1) {
      if (rows * across >= count) {
        return { across, hh, open: count }
      }
    }
  }

  const rows = Math.max(0, Math.floor((space - BALL * 2) / (LOW * 2 + GAP)))

  return { across: most, hh: LOW, open: rows * most }
}

/** Gives every drop its place. Order within a place is the order they came in, so nothing jumps when one leaves. */
export function settle(metal: Metal, items: readonly Placed[]): void {
  const shown = items.slice(0, MAX_DROPS)
  const known = new Set(shown.map(item => item.id))

  for (const item of shown) {
    const drop = metal.drops.find(other => other.id === item.id)

    if (!drop) {
      if (item.fate === 'working') {
        // Torn off along the box, not all from one point.
        // Folded small, that is under their row, clear of the words beside it.
        const aside = Math.sin(metal.drops.length * 2.4 + 0.6)
        const x = metal.row
          ? metal.row.x + (metal.row.width / 2) * (1 + aside * 0.8)
          : metal.box.x + aside * metal.box.hw * 0.62

        metal.drops.push({
          blend: 34,
          born: metal.clock + metal.drops.filter(other => metal.clock - other.born < 0.05).length * 0.045,
          endedAt: 0,
          fate: 'working',
          heat: 0.6,
          hh: 9,
          home: { hh: 16, hw: 16, open: false, x, y: boxTop(metal) - 40 },
          hw: 9,
          id: item.id,
          opened: 0,
          rim: 16,
          vhh: 0,
          vhw: 0,
          vx: 0,
          vy: 0,
          x,
          y: metal.box.y - metal.box.hh * 0.4
        })
      }
    } else if (drop.fate === 'working' && item.fate !== 'working') {
      finish(metal, drop, item.fate)
    }
  }

  for (const drop of metal.drops) {
    if (drop.fate === 'working' && !known.has(drop.id)) {
      finish(metal, drop, 'done')
    }
  }

  const working = shown.filter(item => item.fate === 'working')

  if (metal.row) {
    const { width, x, y } = metal.row
    const pitch = Math.min(SMALL * 2 + 6, width / Math.max(1, working.length))
    // Many are smaller, so they stay beads and do not run together.
    const size = Math.max(3, Math.min(SMALL, pitch / 2 - 1.5))
    metal.columns = []
    working.forEach((item, index) => {
      const drop = metal.drops.find(other => other.id === item.id)

      if (drop) {
        drop.home = { hh: size, hw: size, open: false, x: x + pitch * (index + 0.5), y }
      }
    })

    return
  }

  const places = PLACE_ORDER.filter(place => working.some(item => item.place === place))
  const each = metal.width / Math.max(1, places.length)
  const bottom = boxTop(metal) - NECK
  const first = metal.top + PLACE_TITLE
  const space = Math.max(0, bottom - first)

  metal.columns = places.map((place, index) => ({
    count: working.filter(item => item.place === place).length,
    place,
    width: each - 24,
    x: each * index + 12,
    y: first
  }))

  for (const column of metal.columns) {
    const { place, width, x } = column
    const here = working.filter(item => item.place === place)
    const { across, hh, open } = arrange(
      here.length,
      width,
      space,
      here.some(item => item.tall)
    )

    // The busiest are open; each keeps its spot in the order it came.
    const opened = new Set(
      here.length <= open
        ? here.map(item => item.id)
        : [...here]
            .sort((a, b) => b.touched - a.touched)
            .slice(0, open)
            .map(item => item.id)
    )

    const cell = Math.min(440, width / Math.min(across, Math.max(1, opened.size)))
    const rows = Math.ceil(opened.size / across)
    // Few windows hang a little into the room instead of sticking to its ceiling.
    column.y = first + Math.max(0, space - rows * (hh * 2 + GAP) - (here.length > opened.size ? BALL * 3 : 0)) * 0.3
    let window = 0
    let bead = 0
    const beads = here.length - opened.size
    const pitch = Math.min(BALL * 2 + 8, width / Math.max(1, beads))

    for (const item of here) {
      const home = metal.drops.find(drop => drop.id === item.id)?.home

      if (!home) {
        continue
      }

      if (opened.has(item.id)) {
        Object.assign(home, {
          hh,
          hw: cell / 2 - GAP / 2,
          open: true,
          x: x + cell * ((window % across) + 0.5),
          y: column.y + hh + Math.floor(window / across) * (hh * 2 + GAP)
        })
        window += 1
      } else {
        const size = Math.min(BALL, pitch / 2 - 1)

        Object.assign(home, { hh: size, hw: size, open: false, x: x + pitch * (bead + 0.5), y: bottom - BALL })
        bead += 1
      }
    }
  }
}

function finish(metal: Metal, drop: Drop, fate: Fate): void {
  drop.fate = fate
  drop.endedAt = metal.clock
  drop.heat = 1
}

function spring(at: number, speed: number, to: number, stiff: number, damp: number, dt: number): [number, number] {
  const next = speed + ((to - at) * stiff - speed * damp) * dt

  return [at + next * dt, next]
}

function moveDrop(metal: Metal, drop: Drop, dt: number): void {
  const age = metal.clock - drop.born
  const { home } = drop

  if (age < 0) {
    return
  }

  drop.heat *= Math.exp(-dt * 2.2)

  if (drop.fate !== 'working') {
    // It closes, hangs for a beat, and drops.
    const out = metal.clock - drop.endedAt
    const size = 15
    const fast = Math.min(0.5, Math.abs(drop.vy) / 1500)
    ;[drop.hw, drop.vhw] = spring(drop.hw, drop.vhw, size * (1 - fast * 0.5), 260, 24, dt)
    ;[drop.hh, drop.vhh] = spring(drop.hh, drop.vhh, size * (1 + fast), 260, 24, dt)
    drop.opened = Math.max(0, drop.opened - dt * 7)
    drop.rim += (15 - drop.rim) * Math.min(1, dt * 14)
    drop.blend += (28 - drop.blend) * Math.min(1, dt * 8)

    if (out > 0.32) {
      drop.vy += 1650 * dt
      drop.vx *= Math.exp(-dt * 2)
      drop.x += drop.vx * dt
      drop.y += drop.vy * dt
    } else {
      ;[drop.y, drop.vy] = spring(drop.y, drop.vy, drop.y - 5, 60, 10, dt)
    }

    return
  }

  // Up out of the box first, a neck behind it; only then away to its place.
  const rising = age < 0.42
  const x = rising ? drop.x : home.x + Math.sin(metal.clock * 0.8 + drop.born * 9) * (home.open ? 1.5 : 3)
  const y = rising ? boxTop(metal) - 34 : home.y + Math.sin(metal.clock * 1.2 + drop.born * 7) * (home.open ? 1.5 : 3)
  ;[drop.x, drop.vx] = spring(drop.x, drop.vx, x, 58, 11.5, dt)
  ;[drop.y, drop.vy] = spring(drop.y, drop.vy, y, rising ? 120 : 58, rising ? 13 : 11.5, dt)

  const away = rising ? 999 : Math.hypot(home.x - drop.x, home.y - drop.y)
  const landed = away < 46 || (drop.opened > 0.5 && away < 90)
  const speed = Math.hypot(drop.vx, drop.vy)
  const pull = Math.min(0.42, speed / 1500)
  const sideways = speed > 1 ? Math.abs(drop.vx) / speed : 0
  const ball = home.open ? 19 : home.hw
  const beat = drop.heat * 2.5
  const wide = landed ? home.hw + beat : ball * (1 + pull * (sideways * 1.7 - 0.5))
  const high = landed ? home.hh + (home.open ? beat * 0.6 : beat) : ball * (1 + pull * ((1 - sideways) * 1.7 - 0.5))
  ;[drop.hw, drop.vhw] = spring(drop.hw, drop.vhw, wide, 150, 17, dt)
  ;[drop.hh, drop.vhh] = spring(drop.hh, drop.vhh, high, 150, 17, dt)
  drop.hw = Math.max(3, drop.hw)
  drop.hh = Math.max(3, drop.hh)
  // It may swing, but never out of the picture.
  drop.x = Math.min(Math.max(drop.x, drop.hw + EDGE), Math.max(drop.hw + EDGE, metal.width - drop.hw - EDGE))
  drop.y = Math.max(drop.y, metal.top + drop.hh * 0.6)

  const isOpen = landed && home.open && drop.hw > home.hw * 0.86
  drop.opened = Math.max(0, Math.min(1, drop.opened + (isOpen ? 4.5 : -9) * dt))
  drop.rim += ((landed && home.open ? 6.5 : Math.max(7, ball * 0.95)) - drop.rim) * Math.min(1, dt * 9)
  drop.blend += ((rising ? 36 : landed ? 1 : 14) - drop.blend) * Math.min(1, dt * 5)
}

/** One frame. A slow one is caught up in small steps, so the springs never tear. */
export function stepMetal(metal: Metal, seconds: number): void {
  let left = Math.min(0.05, Math.max(0, seconds))

  while (left > 0) {
    const dt = Math.min(STEP, left)
    left -= dt
    metal.clock += dt
    metal.flash *= Math.exp(-dt * 2.4)
    metal.ember += (metal.emberTarget - metal.ember) * Math.min(1, dt * 5)
    metal.line += (metal.lineTarget - metal.line) * Math.min(1, dt * 6)

    for (const drop of metal.drops) {
      moveDrop(metal, drop, dt)
    }

    // Back in the box: its light runs along the edge, which itself stays still.
    for (const drop of metal.drops) {
      if (drop.fate !== 'working' && drop.y > boxTop(metal) + 5) {
        metal.flash = Math.min(1, metal.flash + 0.35)
      }
    }

    metal.drops = metal.drops.filter(drop => drop.fate === 'working' || drop.y <= boxTop(metal) + 5)
  }
}

/** Everything where it belongs at once, for people who asked for no motion. */
export function snapMetal(metal: Metal): void {
  metal.drops = metal.drops.filter(drop => drop.fate === 'working')

  for (const drop of metal.drops) {
    const { hh, hw, open, x, y } = drop.home
    Object.assign(drop, {
      blend: 1,
      hh,
      hw,
      opened: open ? 1 : 0,
      rim: open ? 6.5 : hw,
      vhh: 0,
      vhw: 0,
      vx: 0,
      vy: 0,
      x,
      y
    })
  }
}

export interface Body {
  blend: number
  hh: number
  hw: number
  lit: number
  radius: number
  rim: number
  x: number
  y: number
}

/** Everything that is metal besides the box, for the shader. */
export function bodiesOf(metal: Metal): Body[] {
  const { clock } = metal
  const bodies: Body[] = []

  for (const drop of metal.drops) {
    if (clock >= drop.born) {
      bodies.push({
        blend: drop.blend,
        hh: drop.hh,
        hw: drop.hw,
        lit: (drop.fate === 'working' ? 0.45 : 0.9) + drop.heat * 0.8,
        radius: CORNER + (1 - drop.opened) * 56,
        rim: drop.rim,
        x: drop.x,
        y: drop.y
      })
    }
  }

  return bodies.slice(0, MAX_DROPS)
}
