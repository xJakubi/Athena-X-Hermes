import type { UsageRow } from '@hermes/shared'
import { describe, expect, it } from 'vitest'

import { amount, bars, buckets, flows, groups, inScope, modelName, money, niceTop, totals } from './usage'

const row = (changes: Partial<UsageRow>): UsageRow => ({
  at: '2026-12-25',
  cache_read: 0,
  cache_write: 0,
  input: 0,
  model: 'claude-opus-5-6',
  output: 0,
  paid: 'plan',
  project: 'shop',
  requests: 1,
  source: 'claude-code',
  usd: 1,
  ...changes
})

describe('usage', () => {
  it('gives each gauge its own requests', () => {
    const rows = [
      row({}),
      row({ model: 'claude-fable-5-2', source: 'hermes' }),
      row({ model: 'claude-sonnet-5-5', source: 'copilot' }),
      row({ model: 'muse-glimmer', paid: 'local', source: 'hermes' })
    ]

    const count = (scope: Parameters<typeof inScope>[1]) => rows.filter(item => inScope(item, scope)).length

    expect([count('all'), count('claude'), count('fable'), count('copilot')]).toEqual([4, 2, 1, 1])
  })

  it('names models the way their makers do', () => {
    expect(['claude-opus-5-6', 'gpt-6.1-sol', 'gemini-4-neon', 'mai-code-2-flash'].map(modelName)).toEqual([
      'Claude Opus 5.6',
      'GPT-6.1 Sol',
      'Gemini 4 Neon',
      'MAI Code 2 Flash'
    ])
  })

  it('leaves requests without a price out of the price per million', () => {
    const sum = totals([row({ cache_read: 900_000, input: 100_000, usd: 2 }), row({ input: 5_000_000, usd: null })])

    expect(sum).toMatchObject({ cost: 2, perMillion: 2, requests: 2, tokens: 6_000_000, unpriced: 1 })
    expect(sum.cacheShare).toBeCloseTo(0.15)
  })

  it('shows idle days as gaps', () => {
    const days = buckets(new Date(2026, 11, 23).toISOString(), 'week', new Date(2026, 11, 26, 3))
    const chart = bars(groups([row({ usd: 4 })], 'model', 'cost'), days)

    expect(days).toEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'])
    expect(chart.map(bar => bar.total)).toEqual([0, 0, 4, 0])
    expect(buckets(new Date(2026, 11, 25, 22).toISOString(), 'day', new Date(2026, 11, 26, 0, 30))).toEqual([
      '2026-12-25T22',
      '2026-12-25T23',
      '2026-12-26T00'
    ])
  })

  it('keeps the largest five and adds the rest up', () => {
    const rows = [7, 6, 5, 4, 3, 2, 1].map(usd => row({ project: `p${usd}`, usd }))
    const ranked = groups(rows, 'project', 'cost')
    const [bar] = bars(ranked, ['2026-12-25'])

    expect(ranked[0]).toMatchObject({ average: 7, max: 7, min: 7, name: 'p7', share: 0.25 })
    expect(bar!.parts.map(part => [part.name, part.value])).toEqual([
      ['p7', 7],
      ['p6', 6],
      ['p5', 5],
      ['p4', 4],
      ['p3', 3],
      ['Others', 3]
    ])
    expect(bar!.total).toBe(28)
  })

  it('lets the money flow so that every column adds up to the total of the page', () => {
    const rows = Array.from({ length: 200 }, (_, index) =>
      row({
        at: `2026-12-${10 + (index % 9)}`,
        model: `model-${index % 7}`,
        project: `p${index % 12}`,
        source: (['claude-code', 'copilot', 'hermes'] as const)[index % 3],
        usd: index % 10 ? 0.1 + index / 7 : null
      })
    )

    for (const scope of ['all', 'copilot'] as const) {
      const shown = rows.filter(item => inScope(item, scope))
      const found = flows(shown)
      const names = (of: 'model' | 'program' | 'project') => new Set(found.map(flow => flow[of]))

      expect(found.reduce((sum, flow) => sum + flow.usd, 0)).toBeCloseTo(totals(shown).cost, 9)
      expect(names('model').size).toBe(6)
      expect(names('model')).toContain('Other models')
      expect(names('program').size).toBe(scope === 'all' ? 3 : 1)
    }

    expect(new Set(flows(rows).map(flow => flow.project)).size).toBe(9)
  })

  it('names all of a few, keeps the largest of many, and leaves out what cost nothing', () => {
    const many = flows([9, 8, 7, 6, 5, 4, 3, 2, 1, 0.5].map(usd => row({ project: `p${usd}`, usd })))

    expect(many.map(flow => [flow.project, flow.usd])).toEqual([
      ['p9', 9],
      ['p8', 8],
      ['p7', 7],
      ['p6', 6],
      ['p5', 5],
      ['p4', 4],
      ['p3', 3],
      ['p2', 2],
      ['Other projects', 1.5]
    ])
    expect(flows([row({ project: '' }), row({ at: '2026-12-24', project: '' })])).toEqual([
      { model: 'Claude Opus 5.6', program: 'Claude Code', project: 'No project', usd: 2 }
    ])
    expect(flows([row({ usd: null }), row({ paid: 'local', usd: 0 })])).toEqual([])
  })

  it('writes amounts to be read', () => {
    expect(money(1234.5, 'eur', { eur_per_usd: 0.9 })).toBe('€1,111.05')
    expect(money(1234.5, 'eur', { eur_per_usd: null })).toBe('$1,234.50')
    expect(money(0.001, 'usd', { eur_per_usd: 0.9 })).toBe('<$0.01')
    expect([999, 12_340, 5_600_000, 30_790_000_000].map(amount)).toEqual(['999', '12.34 k', '5.6 m', '30.79 bn'])
    expect([0, 0.7, 4439, 5000].map(niceTop)).toEqual([1, 0.8, 5000, 5000])
  })
})
