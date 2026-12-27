import type { Paint } from '../metal/engine'
import { ball, box, segment, type Shape } from '../metal/shapes'
import { clamp, lerp, smooth, Spring } from '../metal/spring'

import type { River, RiverLink, RiverNode } from './river-layout'

/** Half the thickness of a node, and how far its strands keep from its middle. */
const NODE = 5
const SHORE = 7
/** A strand is a bundle of threads about this thick. */
const THREAD = 10
/** Short enough that a steep strand looks bent, not folded. */
const SEGMENT = 14
/** Segments and threads per draw call. The shader looks at every shape of a call for every pixel of it, so small calls
 *  are what lets a weak graphics chip keep up. */
const PIECE = 3
const THREADS = 3
const LIGHTS = 4
/** Enough to round the joints; more shows as a knot at every one of them. */
const MELT = 0.15
const MAX_RATIO = 2

const STIFF = 90
const DAMP = 17

/** How strands look: on their own, on the node under the pointer, and beside it. */
const REST = { alpha: 0.72, lit: 0 }
const LIT = { alpha: 1, lit: 0.3 }
const DIM = { alpha: 0.4, lit: 0 }

interface NodeMotion {
  height: Spring
  lit: Spring
  node: RiverNode
  y: Spring
}

interface LinkMotion {
  alpha: Spring
  link: RiverLink
  lit: Spring
  phase: number
  width: Spring
  y1: Spring
  y2: Spring
}

export interface RiverMotion {
  /** Paints the river on its way to where it should be. `names` ride along with their nodes. */
  paint: (paint: Paint, river: River, hot: null | string, names: ReadonlyMap<string, HTMLElement>) => boolean
}

const spring = (value: number) => new Spring(value, STIFF, DAMP)

/** Every strand sways in its own time, and in the same one after the numbers changed. */
function phaseOf(id: string): number {
  let hash = 0

  for (const letter of id) {
    hash = (hash * 31 + letter.charCodeAt(0)) % 6283
  }

  return hash / 1000
}

interface Course {
  alpha: number
  /** How much of it has grown, from the left. */
  grown: number
  lit: number
  phase: number
  width: number
  x1: number
  x2: number
  y1: number
  y2: number
}

/**
 * Edges of the pieces, on whole device pixels: the engine rounds a clip's left edge and its width each by itself, and
 * anywhere else two pieces would overlap or leave a seam.
 */
const snap = (x: number, ratio: number) => Math.round(x * ratio) / ratio

function drawStrand({ draw, height, time }: Paint, course: Course, ratio: number): void {
  const { alpha, grown, lit, phase, width, x1, x2, y1, y2 } = course
  const count = clamp(Math.round((x2 - x1) / SEGMENT), 10, 48)
  const threads = Math.max(1, Math.round(width / THREAD))
  const thickness = width / threads
  const radius = Math.max(0.7, thickness * 0.43)
  const last = Math.ceil(count * grown)

  const point = (thread: number, index: number): [number, number] => {
    const share = Math.min(index / count, grown)
    const sway = Math.sin(share * 7 - time * 1.6 + thread * 1.9 + phase) * thickness * 0.32 * Math.sin(share * Math.PI)

    return [lerp(x1, x2, share), lerp(y1, y2, smooth(0, 1, share)) + (thread + 0.5) * thickness - width / 2 + sway]
  }

  for (let first = 0; first < threads; first += THREADS) {
    for (let start = 0; start < last; start += PIECE) {
      const end = Math.min(last, start + PIECE)
      const shapes: Shape[] = []

      for (let thread = first; thread < Math.min(threads, first + THREADS); thread += 1) {
        // One segment more on both sides, so the light runs over the edge without a break.
        for (let index = Math.max(0, start - 1); index < Math.min(last, end + 1); index += 1) {
          shapes.push(segment(point(thread, index), point(thread, index + 1), radius, radius, { k: MELT, lit }))
        }
      }

      const from = start ? snap(lerp(x1, x2, start / count), ratio) : snap(x1 - thickness, ratio)
      const to = end < last ? snap(lerp(x1, x2, end / count), ratio) : snap(x2 + thickness, ratio)
      draw(shapes, { alpha, clip: [from, -20, to - from, height + 40], pad: lit > 0.02 ? 14 : 2 })
    }
  }
}

function drawLights({ draw, time }: Paint, course: Course): void {
  const { alpha, grown, phase, width, x1, x2, y1, y2 } = course
  const threads = Math.max(1, Math.round(width / THREAD))
  const strength = clamp((alpha - DIM.alpha) / (LIT.alpha - DIM.alpha)) * 0.65 + 0.35

  for (let index = 0; index < Math.min(LIGHTS, threads + 1); index += 1) {
    const share = (time * 0.16 + index / LIGHTS + phase) % 1

    if (share < grown) {
      const x = lerp(x1, x2, share)
      const y = lerp(y1, y2, smooth(0, 1, share)) + (index - 1) * (width / threads) * 0.7
      draw([ball(x, y, 2.6, { lit: 1.3, sx: 1.8 })], {
        alpha: strength * Math.sin(share * Math.PI),
        halo: 1.4,
        pad: 30
      })
    }
  }
}

export function createRiverMotion(): RiverMotion {
  const growth = new Spring(0, 22, 9.4)
  const nodes = new Map<string, NodeMotion>()
  const links = new Map<string, LinkMotion>()
  let shown: null | River = null

  /** Where a strand that is new meets a node that may still be on its way. */
  const shore = (id: string, y: number) => {
    const found = nodes.get(id)

    return found ? found.y.value + (y - found.node.y) * (found.height.value / found.node.height) : y
  }

  const aim = (river: River) => {
    shown = river

    for (const motion of nodes.values()) {
      motion.height.to = 0
    }

    for (const motion of links.values()) {
      motion.width.to = 0
    }

    for (const node of river.nodes) {
      const known = nodes.get(node.id)
      const motion = known ?? { height: spring(0), lit: new Spring(0.2, 170, 22), node, y: spring(node.y) }
      Object.assign(motion, { node })
      motion.height.to = node.height
      motion.y.to = node.y
      nodes.set(node.id, motion)
    }

    for (const link of river.links) {
      const known = links.get(link.id)

      const motion = known ?? {
        alpha: new Spring(REST.alpha, 170, 22),
        link,
        lit: new Spring(REST.lit, 170, 22),
        phase: phaseOf(link.id),
        width: spring(0),
        y1: spring(shore(link.from, link.y1)),
        y2: spring(shore(link.to, link.y2))
      }

      Object.assign(motion, { link })
      motion.width.to = link.width
      motion.y1.to = link.y1
      motion.y2.to = link.y2
      links.set(link.id, motion)
    }

    // On arrival the river is there at once and only runs in from the left.
    if (growth.value === 0) {
      for (const { height, y } of nodes.values()) {
        height.set(height.to)
        y.set(y.to)
      }

      for (const { width, y1, y2 } of links.values()) {
        width.set(width.to)
        y1.set(y1.to)
        y2.set(y2.to)
      }
    }
  }

  return {
    paint: (paint, river, hot, names) => {
      const { dt } = paint

      if (river !== shown) {
        aim(river)
      }

      growth.to = 1
      const grown = clamp(growth.step(dt))
      const ratio = Math.min(MAX_RATIO, window.devicePixelRatio || 1)

      for (const [id, { alpha, link, lit, phase, width, y1, y2 }] of links) {
        const look = hot === null ? REST : link.from === hot || link.to === hot ? LIT : DIM
        alpha.to = look.alpha
        lit.to = look.lit

        for (const each of [alpha, lit, width, y1, y2]) {
          each.step(dt)
        }

        if (width.to === 0 && width.value < 0.3) {
          links.delete(id)

          continue
        }

        const course: Course = {
          alpha: alpha.value * clamp(width.value / 1.5),
          grown: clamp(grown * 2 - link.stage),
          lit: Math.max(0, lit.value),
          phase,
          width: Math.max(0.5, width.value),
          x1: link.x1 + SHORE,
          x2: link.x2 - SHORE,
          y1: y1.value,
          y2: y2.value
        }

        if (course.grown > 0) {
          drawStrand(paint, course, ratio)
          drawLights(paint, course)
        }
      }

      for (const [id, { height, lit, node, y }] of nodes) {
        lit.to = id === hot ? 1 : 0.2
        lit.step(dt)
        height.step(dt)
        y.step(dt)

        if (height.to === 0 && height.value < 0.5) {
          nodes.delete(id)

          continue
        }

        const half = (Math.max(0, height.value) / 2) * clamp(grown * 2.4 - node.column * 0.7) + 0.5
        paint.draw([box(node.x, y.value, NODE, half, { lit: lit.value, r: NODE, rim: NODE })])

        const name = names.get(id)

        // React has put the name where the node is going. Until it is there the name keeps to the node, and stays out
        // of sight while it passes other names.
        if (name) {
          const off = y.value - y.to
          const far = smooth(4, node.slot / 2, Math.abs(off))
          name.style.translate = Math.abs(off) < 0.05 ? '' : `0 ${off.toFixed(2)}px`
          name.style.opacity = far ? (1 - far).toFixed(2) : ''
        }
      }

      // The lights always run. The engine rests a surface nobody can see and paints one still picture without motion.
      return nodes.size > 0
    }
  }
}
