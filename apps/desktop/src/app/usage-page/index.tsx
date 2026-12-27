import './usage-page.css'

import type { UsageReportResult, UsageRow } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import { onGatewayEvent } from '@/contrib/events'
import { $gateway } from '@/store/gateway'
import { $activeGatewayProfile } from '@/store/profile'
import { $gatewayState } from '@/store/session'

import { $planLimits, allLimits, type PlanLimit } from '../studio/plan-limits'

import { Rivers } from './rivers'
import {
  amount,
  type Bar,
  bars,
  bucketName,
  buckets,
  type Currency,
  flows,
  type Group,
  type GroupBy,
  groups,
  inScope,
  type Metric,
  money,
  niceTop,
  type Period,
  type Scope,
  SERIES,
  totals
} from './usage'

const PERIODS = { day: '24 hours', week: '7 days', month: '30 days', year: 'Year' } as const
const CURRENCIES = { eur: '€', usd: '$' } as const
const GROUPS = { model: 'Model', source: 'App', project: 'Project' } as const
const METRICS = { cost: 'Cost', tokens: 'Tokens', requests: 'Requests' } as const

const SCOPES: Record<Scope, string> = {
  all: 'Everything',
  claude: 'Claude',
  copilot: 'Copilot',
  fable: 'Fable'
}

const SCOPE_ORDER: readonly Scope[] = ['all', 'claude', 'fable', 'copilot']

/** While old logs are read the page asks again this often, and the bars grow as they are counted. */
const READING_EVERY = 600
const EVERY = 60_000

/** A choice that is still there next time. */
function useKept<T extends string>(name: string, options: Record<T, string>, fallback: T) {
  const key = `studio.usage.${name}`

  const [value, setValue] = useState<T>(() => {
    const kept = window.localStorage.getItem(key)

    return kept && kept in options ? (kept as T) : fallback
  })

  return [
    value,
    (next: T) => {
      window.localStorage.setItem(key, next)
      setValue(next)
    }
  ] as const
}

function Choice<T extends string>({
  label,
  onChange,
  options,
  value
}: {
  label: string
  onChange: (value: T) => void
  options: Record<T, string>
  value: T
}) {
  const ids = Object.keys(options) as T[]

  return (
    <div aria-label={label} className="usage-choice" role="radiogroup">
      {ids.map(id => (
        <button aria-checked={id === value} key={id} onClick={() => onChange(id)} role="radio" type="button">
          {options[id]}
        </button>
      ))}
    </div>
  )
}

/** A number that runs to its new value and settles like a weight on a spring. It writes its own text, so a run costs
 *  the page no renders. */
function Rolling({ format, value }: { format: (value: number) => string; value: number }) {
  const text = useRef<HTMLSpanElement>(null)
  const motion = useRef({ at: 0, speed: 0 })

  useLayoutEffect(() => {
    const now = motion.current
    const close = Math.max(Math.abs(value - now.at) * 0.0005, 1e-6)
    let frame = 0
    let last = performance.now()

    const write = () => {
      if (text.current) {
        text.current.textContent = format(now.at)
      }
    }

    const step = (time: number) => {
      const seconds = Math.min(0.032, Math.max(0, time - last) / 1000)
      last = time
      now.speed += ((value - now.at) * 90 - now.speed * 17) * seconds
      now.at = Math.max(0, now.at + now.speed * seconds)

      if (Math.abs(value - now.at) < close && Math.abs(now.speed) < close * 20) {
        Object.assign(now, { at: value, speed: 0 })
      } else {
        frame = requestAnimationFrame(step)
      }

      write()
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      Object.assign(now, { at: value, speed: 0 })
    } else if (now.at !== value) {
      frame = requestAnimationFrame(step)
    }

    write()

    return () => cancelAnimationFrame(frame)
  }, [format, value])

  return <span ref={text} />
}

function useReport(period: Period) {
  const connected = useStore($gatewayState) === 'open'
  const profile = useStore($activeGatewayProfile)
  const [read, setRead] = useState<{ period: Period; report: UsageReportResult } | null>(null)
  const [error, setError] = useState<null | string>(null)

  useEffect(() => {
    if (!connected) {
      return
    }

    let gone = false
    let timer = 0

    const load = async () => {
      window.clearTimeout(timer)
      let next = EVERY

      try {
        const report = await $gateway.get()?.request<UsageReportResult>('usage.report', { period, profile }, 60_000)

        if (gone) {
          return
        }

        if (report) {
          setRead({ period, report })
          setError(null)
          next = report.reading === null ? EVERY : READING_EVERY
        }
      } catch (failure) {
        if (gone) {
          return
        }

        setError(failure instanceof Error ? failure.message : String(failure))
      }

      window.clearTimeout(timer)
      timer = window.setTimeout(load, next)
    }

    void load()
    const off = onGatewayEvent('message.complete', () => void load())

    return () => {
      gone = true
      window.clearTimeout(timer)
      off()
    }
  }, [connected, period, profile])

  return { error, read }
}

function LimitCard({
  limit,
  onSelect,
  scope,
  selected
}: {
  limit?: PlanLimit
  onSelect: () => void
  scope: Scope
  selected: boolean
}) {
  return (
    <button
      aria-pressed={selected}
      className="usage-limit"
      data-state={limit?.state}
      onClick={onSelect}
      style={{ '--level': limit?.level ?? 0 } as CSSProperties}
      type="button"
    >
      <span>{SCOPES[scope]}</span>
      <b>{scope === 'all' ? 'All three' : (limit?.used ?? 'No limit read')}</b>
      <span aria-hidden className="usage-limit-bar" data-empty={limit ? undefined : ''} />
      <small>
        {scope === 'all'
          ? 'Claude Code, Copilot and Hermes'
          : limit
            ? `${limit.detail}. ${limit.resets}`
            : 'Not signed in'}
      </small>
    </button>
  )
}

function Chart({
  format,
  items,
  title,
  unit
}: {
  format: (value: number) => string
  items: Bar[]
  title: string
  /** What one is worth as it is shown, so the scale is round in euros too. */
  unit: number
}) {
  const [over, setOver] = useState<null | number>(null)
  const top = niceTop(Math.max(0, ...items.map(item => item.total)) * unit) / unit
  const shown = over === null ? undefined : items[over]
  const marks = [...new Set([0, Math.floor((items.length - 1) / 2), items.length - 1])]

  return (
    <div aria-label={title} className="usage-chart" role="img">
      <div aria-hidden className="usage-scale">
        <span>{format(top)}</span>
        <span>{format(top / 2)}</span>
        <span>{format(0)}</span>
      </div>
      <div
        className="usage-bars"
        onPointerLeave={() => setOver(null)}
        onPointerMove={event => {
          const box = event.currentTarget.getBoundingClientRect()
          const index = Math.floor(((event.clientX - box.left) / box.width) * items.length)
          setOver(Math.max(0, Math.min(items.length - 1, index)))
        }}
      >
        {items.map((item, index) => (
          <div
            className="usage-bar"
            data-over={index === over || undefined}
            key={item.key}
            style={{ '--index': index / items.length, '--level': item.total / top } as CSSProperties}
          >
            <div>
              {item.parts.map(
                part =>
                  part.value > 0 && (
                    <span data-series={part.series} key={part.series} style={{ flexGrow: part.value / item.total }} />
                  )
              )}
            </div>
          </div>
        ))}
        {shown && over !== null && (
          <div
            className="usage-tip"
            data-left={over > items.length / 2 ? '' : undefined}
            style={{ '--at': (over + 0.5) / items.length } as CSSProperties}
          >
            <b>{bucketName(shown.key, true)}</b>
            {shown.total > 0 ? (
              shown.parts
                .filter(part => part.value > 0)
                .map(part => (
                  <span key={part.series}>
                    <i data-series={part.series} />
                    {part.name}
                    <em>{format(part.value)}</em>
                  </span>
                ))
            ) : (
              <span>Nothing used</span>
            )}
            {shown.total > 0 && (
              <span className="usage-tip-total">
                Total<em>{format(shown.total)}</em>
              </span>
            )}
          </div>
        )}
      </div>
      <div aria-hidden className="usage-marks">
        {marks.map(index => (
          <span key={index} style={{ '--at': (index + 0.5) / items.length } as CSSProperties}>
            {items[index] && bucketName(items[index].key)}
          </span>
        ))}
      </div>
    </div>
  )
}

/** A table longer than this starts folded. */
const SHORT = 10

type Column = 'average' | 'max' | 'min' | 'name' | 'total'

function Table({
  format,
  hourly,
  ranked,
  title
}: {
  format: (value: number) => string
  hourly: boolean
  ranked: Group[]
  title: string
}) {
  const [sort, setSort] = useState<{ by: Column; up: boolean }>({ by: 'total', up: false })
  const [all, setAll] = useState(false)
  const unit = hourly ? 'hour' : 'day'

  const columns: [Column, string][] = [
    ['name', title],
    ['min', `Lowest ${unit}`],
    ['max', `Highest ${unit}`],
    ['average', `Average a ${unit}`],
    ['total', 'Total']
  ]

  const sorted = useMemo(() => {
    const turn = sort.up ? 1 : -1

    return ranked
      .map((group, series) => ({ group, series: Math.min(series, SERIES) }))
      .sort(({ group: a }, { group: b }) =>
        sort.by === 'name' ? turn * a.name.localeCompare(b.name) : turn * (a[sort.by] - b[sort.by])
      )
  }, [ranked, sort])

  return (
    <div className="usage-wide">
      <table className="usage-table">
        <thead>
          <tr>
            {columns.map(([id, name]) => (
              <th aria-sort={sort.by === id ? (sort.up ? 'ascending' : 'descending') : undefined} key={id} scope="col">
                <button
                  onClick={() => setSort(now => ({ by: id, up: now.by === id ? !now.up : id === 'name' }))}
                  type="button"
                >
                  {name}
                </button>
              </th>
            ))}
            <th scope="col">Share</th>
          </tr>
        </thead>
        <tbody>
          {(all ? sorted : sorted.slice(0, SHORT)).map(({ group, series }) => (
            <tr key={group.name}>
              <th scope="row">
                <i data-series={series} />
                {group.name}
              </th>
              <td>{format(group.min)}</td>
              <td>{format(group.max)}</td>
              <td>{format(group.average)}</td>
              <td>{format(group.total)}</td>
              <td>
                <span
                  className="usage-share"
                  data-series={series}
                  style={{ '--level': group.share } as CSSProperties}
                />
                {`${(group.share * 100).toFixed(1)}%`}
              </td>
            </tr>
          ))}
        </tbody>
        {sorted.length > SHORT && (
          <tfoot>
            <tr>
              <td colSpan={6}>
                <button onClick={() => setAll(!all)} type="button">
                  {all ? 'Show fewer' : `Show all ${sorted.length}`}
                </button>
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

const PAID: { name: string; note: string; of: (row: UsageRow) => boolean }[] = [
  {
    name: 'Claude plan',
    note: 'Your plan covers this. You pay its fixed price, not this amount.',
    of: row => row.paid === 'plan' && row.source !== 'copilot'
  },
  {
    name: 'Copilot plan',
    note: "GitHub's own price for each request, counted against your credits.",
    of: row => row.paid === 'plan' && row.source === 'copilot'
  },
  { name: 'API keys', note: 'Really billed, to the keys you added.', of: row => row.paid === 'key' }
]

const NO_ROWS: UsageRow[] = []

/** What Claude, Copilot and Hermes were worth, behind the gauges beside the clock. */
export function UsagePage() {
  const [search, setSearch] = useSearchParams()
  const asked = search.get('show') ?? 'all'
  const scope = (asked in SCOPES ? asked : 'all') as Scope
  const [period, setPeriod] = useKept<Period>('period', PERIODS, 'month')
  const [currency, setCurrency] = useKept<Currency>('currency', CURRENCIES, 'eur')
  const [by, setBy] = useKept<GroupBy>('by', GROUPS, 'model')
  const [metric, setMetric] = useKept<Metric>('metric', METRICS, 'cost')
  const { error, read } = useReport(period)
  const limits = allLimits(useStore($planLimits), Date.now())
  const report = read?.report
  const found = report?.rows ?? NO_ROWS

  const rows = useMemo(() => found.filter(row => inScope(row, scope)), [found, scope])
  const sum = useMemo(() => totals(rows), [rows])
  const streams = useMemo(() => flows(rows), [rows])
  const ranked = useMemo(() => groups(rows, by, metric).filter(group => group.total > 0), [rows, by, metric])

  const items = useMemo(() => {
    if (!read) {
      return []
    }

    // A year with two months of records starts where the records do.
    const from = Math.max(Date.parse(read.report.from), (read.report.first ?? 0) * 1000)

    return bars(ranked, buckets(new Date(from).toISOString(), read.period, new Date()))
  }, [ranked, read])

  const inMoney = (value: number) => money(value, currency, report ?? { eur_per_usd: null })
  const format = (value: number) => (metric === 'cost' ? inMoney(value) : amount(value))
  const paid = PAID.map(way => ({ ...way, usd: totals(rows.filter(way.of)).cost })).filter(way => way.usd > 0)
  const local = totals(rows.filter(row => row.paid === 'local')).requests
  const counting = !report || report.reading !== null

  const since = report?.first
    ? new Date(report.first * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : null

  return (
    <div className="usage-page" data-waiting={read && read.period !== period ? '' : undefined}>
      <header>
        <h1>Usage</h1>
        <p>What your requests would have cost at API prices, and how much of each plan is left.</p>
      </header>

      <div className="usage-limits">
        {SCOPE_ORDER.map(id => (
          <LimitCard
            key={id}
            limit={limits.find(limit => limit.scope === id)}
            onSelect={() => setSearch(id === 'all' ? {} : { show: id }, { replace: true })}
            scope={id}
            selected={id === scope}
          />
        ))}
      </div>

      <div className="usage-choices">
        <Choice label="Period" onChange={setPeriod} options={PERIODS} value={period} />
        <Choice label="Currency" onChange={setCurrency} options={CURRENCIES} value={currency} />
        {report && report.reading !== null && (
          <span className="usage-reading" role="status" style={{ '--level': report.reading } as CSSProperties}>
            {`Reading your logs, ${Math.round(report.reading * 100)}%`}
          </span>
        )}
        {error && (
          <span className="usage-error" role="alert">
            {error}
          </span>
        )}
      </div>

      <dl className="usage-numbers">
        <div data-main="">
          <dt>Worth at API prices</dt>
          <dd>
            <Rolling format={inMoney} value={sum.cost} />
          </dd>
        </div>
        <div>
          <dt>Requests</dt>
          <dd>
            <Rolling format={value => Math.round(value).toLocaleString('en-US')} value={sum.requests} />
          </dd>
        </div>
        <div>
          <dt>Tokens</dt>
          <dd>
            <Rolling format={amount} value={sum.tokens} />
          </dd>
        </div>
        <div>
          <dt>From cache</dt>
          <dd>
            <Rolling format={value => `${value.toFixed(1)}%`} value={(sum.cacheShare ?? 0) * 100} />
          </dd>
        </div>
        <div>
          <dt>Per million tokens</dt>
          <dd>
            <Rolling format={inMoney} value={sum.perMillion ?? 0} />
          </dd>
        </div>
      </dl>

      <section aria-label="Where the money went">
        {streams.length > 0 ? (
          <Rivers flows={streams} format={inMoney} />
        ) : (
          <p className="usage-empty">
            {counting
              ? 'Counting your requests'
              : rows.length > 0
                ? 'Nothing used in this time has a price.'
                : 'Nothing used in this time.'}
          </p>
        )}
      </section>

      {(paid.length > 0 || local > 0) && (
        <dl className="usage-paid">
          {paid.map(way => (
            <div key={way.name}>
              <dt>{way.name}</dt>
              <dd>
                <Rolling format={inMoney} value={way.usd} />
              </dd>
              <p>{way.note}</p>
            </div>
          ))}
          {local > 0 && (
            <div>
              <dt>On this PC</dt>
              <dd>Free</dd>
              <p>{`${local.toLocaleString('en-US')} requests to your own model.`}</p>
            </div>
          )}
        </dl>
      )}

      {rows.length > 0 && (
        <section>
          <header>
            <h2>{`${read?.period === 'day' ? 'Per hour' : 'Per day'}, by ${GROUPS[by].toLowerCase()}`}</h2>
            <div className="usage-choices">
              <Choice label="Group by" onChange={setBy} options={GROUPS} value={by} />
              <Choice label="Show" onChange={setMetric} options={METRICS} value={metric} />
            </div>
          </header>
          {items.length > 0 && ranked.length > 0 ? (
            <>
              <Chart
                format={format}
                items={items}
                title={`${METRICS[metric]} over time`}
                unit={metric === 'cost' && currency === 'eur' ? (report?.eur_per_usd ?? 1) : 1}
              />
              <ul className="usage-legend">
                {items[0]!.parts.map(part => (
                  <li key={part.series}>
                    <i data-series={part.series} />
                    {part.name}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="usage-empty">{counting ? 'Counting your requests' : 'Nothing to show here.'}</p>
          )}
        </section>
      )}

      {ranked.length > 0 && (
        <Table format={format} hourly={read?.period === 'day'} ranked={ranked} title={GROUPS[by]} />
      )}

      <footer>
        {since && <p>{`Counted on this PC since ${since}. The limits above also include your other devices.`}</p>}
        {sum.unpriced > 0 && (
          <p>{`${sum.unpriced.toLocaleString('en-US')} requests have no known price and are not in the amounts.`}</p>
        )}
        {currency === 'eur' &&
          report &&
          (report.eur_date ? (
            <p>{`Dollars turned into euros at the European Central Bank's rate of ${bucketName(report.eur_date)}.`}</p>
          ) : (
            <p>No euro rate could be read, so amounts are in dollars.</p>
          ))}
      </footer>
    </div>
  )
}
