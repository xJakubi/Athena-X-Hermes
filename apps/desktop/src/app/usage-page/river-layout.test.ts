import { describe, expect, it } from 'vitest'

import { type Column, layoutRiver, nodeAt, type River } from './river-layout'
import { type Flow, OTHER_MODELS, OTHER_PROJECTS } from './usage'

const HEIGHT = 460
const WIDTHS = [576, 640, 900, 1172, 1700]
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)

/** As full as it gets: three programs, six models, nine projects, from thousands down to less than a cent. */
const full: Flow[] = ['Claude Code', 'GitHub Copilot', 'Hermes'].flatMap((program, a) =>
  ['Opus', 'Fable', 'Sonnet', 'Gemini', 'GPT', OTHER_MODELS].flatMap((model, b) =>
    ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', OTHER_PROJECTS].map((project, c) => ({
      model,
      program,
      project,
      usd: 4000 / 6 ** a / 3 ** b / 2 ** c
    }))
  )
)

const cases: Record<string, Flow[]> = {
  'a tiny amount beside a huge one': [
    { model: 'Opus', program: 'Hermes', project: 'one', usd: 9000 },
    { model: 'Fable', program: 'Claude Code', project: 'two', usd: 0.0001 }
  ],
  'everything there is': full,
  'the same for all': full.map(flow => ({ ...flow, usd: 1 })),
  'one single way': [{ model: 'Opus', program: 'Hermes', project: 'one', usd: 3 }]
}

const column = (river: River, index: Column) => river.nodes.filter(node => node.column === index)

describe('layoutRiver', () => {
  it.each(Object.entries(cases))('keeps every name clear of the others and inside the picture: %s', (_, flows) => {
    for (const width of WIDTHS) {
      const river = layoutRiver(flows, width, HEIGHT)

      for (const index of [0, 1, 2] as const) {
        const nodes = column(river, index)

        for (const [place, node] of nodes.entries()) {
          const above = nodes[place - 1]
          expect(node.slot).toBeGreaterThanOrEqual(node.thin ? 18 : 32)
          expect(node.slot).toBeGreaterThanOrEqual(node.height)
          expect(node.y - node.slot / 2).toBeGreaterThanOrEqual(above ? above.y + above.slot / 2 : 0)
        }

        expect(nodes.at(-1)!.y + nodes.at(-1)!.slot / 2).toBeLessThanOrEqual(HEIGHT)
      }

      // The models' names end before the projects begin.
      expect(column(river, 1)[0]!.x + river.room[1]).toBeLessThan(column(river, 2)[0]!.x)
      expect(Math.min(...river.room)).toBeGreaterThanOrEqual(110)
    }
  })

  it('makes strands as thick as their money and lays them side by side on their node', () => {
    const river = layoutRiver(full, 1200, HEIGHT)
    const opus = column(river, 1)[0]!
    const out = river.links.filter(link => link.from === opus.id).sort((a, b) => a.y1 - b.y1)
    const [first, second] = [...out].sort((a, b) => b.usd - a.usd)

    expect(first!.width / second!.width).toBeCloseTo(first!.usd / second!.usd)
    out.slice(1).forEach((link, index) => {
      expect(link.y1 - out[index]!.y1).toBeCloseTo((link.width + out[index]!.width) / 2)
    })
    expect(sum(out.map(link => link.width))).toBeLessThanOrEqual(opus.height + 1e-6)
  })

  it('passes on in every column what came in', () => {
    const river = layoutRiver(full, 1200, HEIGHT)
    const all = sum(full.map(flow => flow.usd))

    for (const index of [0, 1, 2] as const) {
      expect(sum(column(river, index).map(node => node.usd))).toBeCloseTo(all, 6)
    }
  })

  it('puts the gathered rest last, however large it is', () => {
    const river = layoutRiver(
      [...full, { ...full[0]!, model: OTHER_MODELS, project: OTHER_PROJECTS, usd: 1e5 }],
      1200,
      460
    )

    expect(column(river, 1).at(-1)!.name).toBe(OTHER_MODELS)
    expect(column(river, 2).at(-1)!.name).toBe(OTHER_PROJECTS)
  })

  it('moves nothing up or down when the page gets wider', () => {
    const heights = (width: number) => layoutRiver(full, width, HEIGHT).nodes.map(node => node.y)

    expect(heights(600)).toEqual(heights(1700))
  })

  it('has nothing to show without money', () => {
    expect(layoutRiver([], 1200, HEIGHT)).toMatchObject({ links: [], nodes: [] })
  })
})

describe('nodeAt', () => {
  const river = layoutRiver(full, 1200, HEIGHT)

  it('finds a node by its bar and by its name', () => {
    for (const node of river.nodes) {
      const side = node.column === 0 ? -1 : 1
      expect(nodeAt(river, node.x, node.y)).toBe(node.id)
      expect(nodeAt(river, node.x + side * 80, node.y)).toBe(node.id)
    }
  })

  it('finds none out on the strands', () => {
    expect(nodeAt(river, river.nodes[0]!.x + 100, river.nodes[0]!.y)).toBeNull()
  })
})
