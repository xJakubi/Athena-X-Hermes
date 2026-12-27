import { type Flow, OTHER_MODELS, OTHER_PROJECTS } from './usage'

/** Program, model, project. */
export type Column = 0 | 1 | 2

export interface RiverNode {
  column: Column
  /** Thickness of everything that runs through it, in pixels like every length here. */
  height: number
  id: string
  name: string
  /** What it keeps clear of its neighbours: itself or its name, whichever is taller. */
  slot: number
  /** Too low for two lines: name and amount share one. */
  thin: boolean
  usd: number
  x: number
  /** Its middle. */
  y: number
}

export interface RiverLink {
  from: string
  id: string
  /** 0 from program to model, 1 from model to project. */
  stage: 0 | 1
  to: string
  usd: number
  width: number
  /** The middles of the two nodes it joins. */
  x1: number
  x2: number
  y1: number
  y2: number
}

export interface River {
  links: RiverLink[]
  nodes: RiverNode[]
  /** How wide a name may get, per column. */
  room: readonly [number, number, number]
  width: number
}

const COLUMNS: readonly Column[] = [0, 1, 2]
const MARGIN = 12
const LEAST_NODE = 5
const LEAST_LINK = 2
const LEAST_GAP = 3
/** The names in usage-page.css, one line and two. The models' stand on a plate of their own. */
const ONE_LINE: readonly [number, number, number] = [18, 22, 18]
const TWO_LINES: readonly [number, number, number] = [32, 36, 32]
const TWO_LINES_FROM = 20
/** Largest space between two nodes; the few programs may stand further apart. */
const GAP: readonly [number, number, number] = [34, 17, 17]
/** One program with one model is a river, not a flood. */
const MOST_OF_HEIGHT = 0.62
const NAME_GAP = 12
const SPARE_X = 24
const SPARE_Y = 6

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const nodeId = (column: Column, name: string) => `${column}|${name}`
const isRest = (name: string) => name === OTHER_MODELS || name === OTHER_PROJECTS

interface Sum {
  column: Column
  id: string
  name: string
  usd: number
}

/** The three columns, largest first and the gathered rest last. */
function sumColumns(flows: readonly Flow[]): Sum[][] {
  return COLUMNS.map(column => {
    const found = new Map<string, number>()

    for (const flow of flows) {
      const name = [flow.program, flow.model, flow.project][column]!
      found.set(name, (found.get(name) ?? 0) + flow.usd)
    }

    return [...found]
      .map(([name, usd]) => ({ column, id: nodeId(column, name), name, usd }))
      .sort((a, b) => Number(isRest(a.name)) - Number(isRest(b.name)) || b.usd - a.usd || a.name.localeCompare(b.name))
  })
}

type Strand = Pick<RiverLink, 'from' | 'id' | 'stage' | 'to' | 'usd'>

function sumStrands(flows: readonly Flow[]): Strand[] {
  const found = new Map<string, Strand>()

  for (const { model, program, project, usd } of flows) {
    for (const [stage, from, to] of [
      [0, nodeId(0, program), nodeId(1, model)],
      [1, nodeId(1, model), nodeId(2, project)]
    ] as const) {
      const id = `${from}>${to}`
      const known = found.get(id)
      found.set(id, { from, id, stage, to, usd: (known?.usd ?? 0) + usd })
    }
  }

  return [...found.values()]
}

const linkWidth = (usd: number, scale: number) => Math.max(LEAST_LINK, usd * scale)

/** Every strand is at least a hair wide, so a node of many small ones is taller than its money alone. */
function heights(strands: readonly Strand[], scale: number): Map<string, number> {
  const [out, into] = [new Map<string, number>(), new Map<string, number>()]

  for (const { from, to, usd } of strands) {
    out.set(from, (out.get(from) ?? 0) + linkWidth(usd, scale))
    into.set(to, (into.get(to) ?? 0) + linkWidth(usd, scale))
  }

  return new Map(
    [...out.keys(), ...into.keys()].map(id => [id, Math.max(LEAST_NODE, out.get(id) ?? 0, into.get(id) ?? 0)])
  )
}

const isThin = (height: number) => height < TWO_LINES_FROM
const slotOf = (height: number, column: Column) => Math.max(height, (isThin(height) ? ONE_LINE : TWO_LINES)[column])

/** Pixels per dollar: as thick as the fullest column allows with room for every name. */
function fitScale(columns: readonly Sum[][], strands: readonly Strand[], height: number): number {
  const total = columns[0]!.reduce((sum, node) => sum + node.usd, 0)

  const fits = (scale: number) => {
    const tall = heights(strands, scale)

    return columns.every(
      nodes =>
        nodes.reduce((sum, { column, id }) => sum + slotOf(tall.get(id)!, column), 0) +
          LEAST_GAP * (nodes.length - 1) <=
        height
    )
  }

  let low = 0
  let high = (height * MOST_OF_HEIGHT) / total

  if (fits(high)) {
    return high
  }

  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2

    if (fits(middle)) {
      low = middle
    } else {
      high = middle
    }
  }

  return low
}

/** Where every node, name and strand is. The heights depend on the money only, so a wider page moves nothing up or down. */
export function layoutRiver(flows: readonly Flow[], width: number, height: number): River {
  const left = clamp(width * 0.17, 122, 200)
  const right = width - clamp(width * 0.2, 144, 280)
  const middle = (left + right) / 2
  const xs = [left, middle, right] as const
  const room = [left - NAME_GAP, Math.min(right - middle - NAME_GAP * 1.5, 210), width - right - NAME_GAP] as const

  if (!flows.length) {
    return { links: [], nodes: [], room, width }
  }

  const columns = sumColumns(flows)
  const strands = sumStrands(flows)
  const inside = height - MARGIN * 2
  const scale = fitScale(columns, strands, inside)
  const tall = heights(strands, scale)

  const nodes = columns.flatMap((sums, index) => {
    const column = index as Column
    const slots = sums.map(sum => slotOf(tall.get(sum.id)!, column))
    const used = slots.reduce((sum, slot) => sum + slot, 0)
    const gap = Math.min(GAP[column], (inside - used) / Math.max(1, sums.length - 1))
    let top = MARGIN + (inside - used - gap * (sums.length - 1)) / 2

    return sums.map((sum, place): RiverNode => {
      const nodeHeight = tall.get(sum.id)!
      const slot = slots[place]!
      const y = top + slot / 2
      top += slot + gap

      return { ...sum, height: nodeHeight, slot, thin: isThin(nodeHeight), x: xs[column], y }
    })
  })

  return { links: placeLinks(strands, nodes, scale), nodes, room, width }
}

/** At each node the strands lie in the order of where they lead, so they cross as little as they can. */
function placeLinks(strands: readonly Strand[], nodes: readonly RiverNode[], scale: number): RiverLink[] {
  const at = new Map(nodes.map(node => [node.id, node]))

  const stack = (near: 'from' | 'to', far: 'from' | 'to') => {
    const middles = new Map<string, number>()

    for (const node of nodes) {
      const own = strands
        .filter(strand => strand[near] === node.id)
        .sort((a, b) => at.get(a[far])!.y - at.get(b[far])!.y)

      let top = node.y - own.reduce((sum, { usd }) => sum + linkWidth(usd, scale), 0) / 2

      for (const { id, usd } of own) {
        middles.set(id, top + linkWidth(usd, scale) / 2)
        top += linkWidth(usd, scale)
      }
    }

    return middles
  }

  const starts = stack('from', 'to')
  const ends = stack('to', 'from')

  return strands
    .map(strand => ({
      ...strand,
      width: linkWidth(strand.usd, scale),
      x1: at.get(strand.from)!.x,
      x2: at.get(strand.to)!.x,
      y1: starts.get(strand.id)!,
      y2: ends.get(strand.id)!
    }))
    .sort((a, b) => a.stage - b.stage || a.y1 - b.y1 || a.y2 - b.y2)
}

/** The node a pointer means: the nearest whose bar or name it is on, with a little to spare. */
export function nodeAt({ nodes, room }: River, x: number, y: number): null | string {
  const away = (node: RiverNode) => Math.abs(y - node.y) - node.slot / 2

  const [near] = nodes
    .filter(node => {
      const [before, after] = node.column === 0 ? [room[0] + NAME_GAP, SPARE_X] : [SPARE_X, room[node.column]]

      return x >= node.x - before && x <= node.x + after && away(node) <= SPARE_Y
    })
    .sort((a, b) => away(a) - away(b))

  return near?.id ?? null
}
