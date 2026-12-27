import type { UsageReportResult, UsageRow } from '@hermes/shared'

export type Scope = 'all' | 'claude' | 'copilot' | 'fable'
export type Period = 'day' | 'month' | 'week' | 'year'
export type Metric = 'cost' | 'requests' | 'tokens'
export type GroupBy = 'model' | 'project' | 'source'
export type Currency = 'eur' | 'usd'

export const SOURCES: Record<UsageRow['source'], string> = {
  'claude-code': 'Claude Code',
  copilot: 'GitHub Copilot',
  hermes: 'Hermes'
}

export const tokensOf = (row: UsageRow) => row.input + row.output + row.cache_read + row.cache_write

const VALUE: Record<Metric, (row: UsageRow) => number> = {
  cost: row => row.usd ?? 0,
  requests: row => row.requests,
  tokens: tokensOf
}

/** The three gauges and everything together. A Claude model used through Copilot is Copilot's: it bills it. */
export function inScope(row: UsageRow, scope: Scope): boolean {
  if (scope === 'all' || scope === 'copilot') {
    return scope === 'all' || row.source === 'copilot'
  }

  return (
    row.source !== 'copilot' && row.model.startsWith('claude') && (scope === 'claude' || row.model.includes('fable'))
  )
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** "claude-opus-5-6" is Claude Opus 5.6, "gpt-6.1-sol" is GPT-6.1 Sol. */
export function modelName(key: string): string {
  const [family = '', ...rest] = key.replace(/(\d)-(?=\d)/g, '$1.').split('-')

  if (family === 'gpt' && rest.length) {
    return `GPT-${[rest[0], ...rest.slice(1).map(capital)].join(' ')}`
  }

  return [family.length <= 3 ? family.toUpperCase() : capital(family), ...rest.map(capital)].join(' ')
}

export function groupName(row: UsageRow, by: GroupBy): string {
  return by === 'model' ? modelName(row.model) : by === 'source' ? SOURCES[row.source] : row.project || 'No project'
}

export interface Totals {
  cacheShare: null | number
  cost: number
  perMillion: null | number
  requests: number
  tokens: number
  /** Requests of models nobody lists a price for; the cost leaves them out. */
  unpriced: number
}

export function totals(rows: readonly UsageRow[]): Totals {
  const sum = (of: (row: UsageRow) => number) => rows.reduce((total, row) => total + of(row), 0)
  const cost = sum(VALUE.cost)
  const read = sum(row => row.cache_read)
  const sent = read + sum(row => row.input + row.cache_write)
  const priced = sum(row => (row.usd === null ? 0 : tokensOf(row)))

  return {
    cacheShare: sent ? read / sent : null,
    cost,
    perMillion: priced ? (cost / priced) * 1e6 : null,
    requests: sum(VALUE.requests),
    tokens: sum(tokensOf),
    unpriced: sum(row => (row.usd === null ? row.requests : 0))
  }
}

const pad = (value: number) => String(value).padStart(2, '0')

/** Every hour or day from the period's start to now, so an idle day is a gap in the chart and not missing from it. */
export function buckets(from: string, period: Period, now: Date): string[] {
  const at = new Date(from)
  const keys: string[] = []

  while (at <= now && keys.length < 400) {
    const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`

    if (period === 'day') {
      keys.push(`${day}T${pad(at.getHours())}`)
      at.setTime(at.getTime() + 3_600_000)
    } else {
      keys.push(day)
      at.setDate(at.getDate() + 1)
    }
  }

  return keys
}

export interface Group {
  /** Per bucket that had any. */
  at: Map<string, number>
  average: number
  max: number
  min: number
  name: string
  share: number
  total: number
}

export function groups(rows: readonly UsageRow[], by: GroupBy, metric: Metric): Group[] {
  const found = new Map<string, Map<string, number>>()

  for (const row of rows) {
    const name = groupName(row, by)
    const at = found.get(name) ?? new Map<string, number>()
    found.set(name, at.set(row.at, (at.get(row.at) ?? 0) + VALUE[metric](row)))
  }

  const all = rows.reduce((total, row) => total + VALUE[metric](row), 0)

  return [...found]
    .map(([name, at]) => {
      const values = [...at.values()]
      const total = values.reduce((sum, value) => sum + value, 0)

      return {
        at,
        average: total / values.length,
        max: Math.max(...values),
        min: Math.min(...values),
        name,
        share: all ? total / all : 0,
        total
      }
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
}

export const TOP_MODELS = 5
export const TOP_PROJECTS = 8
export const OTHER_MODELS = 'Other models'
export const OTHER_PROJECTS = 'Other projects'

/** What went from one program through one model to one project, in dollars like the rows it is summed from. */
export interface Flow {
  model: string
  program: string
  project: string
  usd: number
}

/**
 * The money of the same rows `totals` counts, so programs, models and projects each add up to the page's total. The
 * largest models and projects keep their names, the rest is gathered.
 */
export function flows(rows: readonly UsageRow[]): Flow[] {
  const largest = (by: GroupBy, count: number) =>
    new Set(
      groups(rows, by, 'cost')
        .slice(0, count)
        .map(group => group.name)
    )

  const models = largest('model', TOP_MODELS)
  const projects = largest('project', TOP_PROJECTS)
  const found = new Map<string, Flow>()

  for (const row of rows) {
    const usd = VALUE.cost(row)

    if (usd <= 0) {
      continue
    }

    const program = groupName(row, 'source')
    const model = groupName(row, 'model')
    const project = groupName(row, 'project')

    const flow: Flow = {
      model: models.has(model) ? model : OTHER_MODELS,
      program,
      project: projects.has(project) ? project : OTHER_PROJECTS,
      usd
    }

    const key = JSON.stringify([flow.program, flow.model, flow.project])
    const known = found.get(key)

    if (known) {
      known.usd += usd
    } else {
      found.set(key, flow)
    }
  }

  return [...found.values()].sort((a, b) => b.usd - a.usd)
}

export const SERIES = 5
export const OTHERS = 'Others'

export interface Bar {
  key: string
  parts: { name: string; series: number; value: number }[]
  total: number
}

/** The chart: the largest groups by themselves, the rest as one. */
export function bars(ranked: readonly Group[], keys: readonly string[]): Bar[] {
  return keys.map(key => {
    const parts = ranked.slice(0, SERIES).map((group, series) => ({
      name: group.name,
      series,
      value: group.at.get(key) ?? 0
    }))

    const rest = ranked.slice(SERIES).reduce((sum, group) => sum + (group.at.get(key) ?? 0), 0)

    if (ranked.length > SERIES) {
      parts.push({ name: OTHERS, series: SERIES, value: rest })
    }

    return { key, parts, total: parts.reduce((sum, part) => sum + part.value, 0) }
  })
}

/** A round number at or just above the highest bar. */
export function niceTop(value: number): number {
  if (value <= 0) {
    return 1
  }

  const power = 10 ** Math.floor(Math.log10(value))

  return ([1, 1.5, 2, 3, 4, 5, 6, 8].find(step => step * power >= value) ?? 10) * power
}

export function money(usd: number, currency: Currency, report: Pick<UsageReportResult, 'eur_per_usd'>): string {
  const inEuro = currency === 'eur' && report.eur_per_usd !== null
  const value = inEuro ? usd * report.eur_per_usd! : usd

  // A cost that rounds to nothing still was one.
  if (value > 0 && value < 0.01) {
    return inEuro ? '<€0.01' : '<$0.01'
  }

  return value.toLocaleString('en-US', { currency: inEuro ? 'EUR' : 'USD', style: 'currency' })
}

export function amount(value: number): string {
  const [unit, size] = value >= 1e9 ? ['bn', 1e9] : value >= 1e6 ? ['m', 1e6] : value >= 1e4 ? ['k', 1e3] : ['', 1]
  const digits = unit && value / size < 100 ? 2 : 0

  return `${(value / size).toLocaleString('en-US', { maximumFractionDigits: digits })}${unit && ` ${unit}`}`
}

export function bucketName(key: string, long = false): string {
  const [day = '', hour] = key.split('T')
  const [year, month, date] = day.split('-').map(Number)
  const at = new Date(year!, month! - 1, date, Number(hour ?? 0))

  if (hour) {
    return long
      ? at.toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', weekday: 'long' })
      : at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  }

  return at.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: long ? 'long' : 'short',
    ...(long && { weekday: 'long' })
  })
}
