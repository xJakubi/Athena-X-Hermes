/** One piece of metal, packed the way the shader reads it. Numbers are CSS pixels in the host's own corner. */
export interface Shape {
  a: readonly [number, number, number, number]
  b: readonly [number, number, number, number]
  /** Half width and half height it can reach from (a.x, a.y), or null for a segment, whose ends are both in `a`. */
  bounds: null | readonly [number, number]
  c: readonly [number, number, number, number]
}

interface Finish {
  /** How far it melts into the shapes before it. */
  k?: number
  lit?: number
  /** Width of the bevel. */
  rim?: number
}

/** The app's one corner, in CSS pixels: barely round. The same as `--studio-corner` in studio.css. */
export const CORNER = 4

interface BoxFinish extends Finish {
  r?: number
  rot?: number
  /** How strongly the call's waves run along its edge. */
  wave?: number
}

const MELT_NONE = 0.01

export function box(x: number, y: number, hw: number, hh: number, finish: BoxFinish = {}): Shape {
  const { k = MELT_NONE, lit = 0, r = CORNER, rim = 2.3, rot = 0, wave = 0 } = finish
  const reach = rot ? Math.hypot(hw, hh) : 0

  return {
    a: [x, y, Math.max(hw, 0.5), Math.max(hh, 0.5)],
    b: [r, rim, lit, k],
    bounds: reach ? [reach, reach] : [hw, hh],
    c: [0, rot, wave, 0]
  }
}

/** A drop. Without a rim of its own it is metal all through; with one it has a dark face. */
export function ball(x: number, y: number, radius: number, finish: { sx?: number; sy?: number } & Finish = {}): Shape {
  const { k = 14, lit = 0, rim, sx = 1, sy = 1 } = finish
  const shape = box(x, y, radius * sx, radius * sy, { k, lit, r: 999, rim: rim ?? radius })

  return rim === undefined ? { ...shape, c: [0, 0, 0, 2] } : shape
}

export function segment(
  from: readonly [number, number],
  to: readonly [number, number],
  r1: number,
  r2 = r1,
  { k = MELT_NONE, lit = 0, rim = Math.max(r1, r2) }: Finish = {}
): Shape {
  return { a: [...from, ...to], b: [r1, rim, lit, k], bounds: null, c: [1, r2, 0, 0] }
}

export function arc(
  x: number,
  y: number,
  radius: number,
  thickness: number,
  from: number,
  sweep: number,
  { k = MELT_NONE, lit = 0, rim = thickness }: Finish = {}
): Shape {
  const reach = radius + thickness

  return { a: [x, y, radius, thickness], b: [0, rim, lit, k], bounds: [reach, reach], c: [2, from, sweep, 0] }
}
