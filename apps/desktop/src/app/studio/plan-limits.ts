import type { PlanLimitsResult, ProviderUsageWindow } from '@hermes/shared'
import { atom } from 'nanostores'

/** The last reading, for the gauges beside the clock and the Usage page behind them. */
export const $planLimits = atom<null | PlanLimitsResult>(null)

export interface PlanLimit {
  /** What was used of what, in a few words. */
  detail: string
  /** What the bar says; the week that caps everything is the plan's own limit, a family's carries its name. */
  label: string
  /** What is left, 0 to 1: how full the glass tube beside the clock is. */
  left: number
  leftText: string
  /** What was used, 0 to 1. */
  level: number
  resets: string
  /** The part of the Usage page this limit belongs to. */
  scope: 'claude' | 'copilot' | 'fable'
  /** Anthropic's own marks for its meters. */
  state: 'critical' | 'ok' | 'warning'
  used: string
  /** The gauge in words: what is left, what was used and when it is full again. */
  words: string
}

const WARNING = 75
const CRITICAL = 90

/** "in 1 d 15 h", or the shorter "in 40 min" near the end. */
export function untilReset(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((at - now) / 60_000))

  if (minutes < 60) {
    return `in ${minutes} min`
  }

  const hours = Math.floor(minutes / 60)

  return hours < 24 ? `in ${hours} h ${minutes % 60} min` : `in ${Math.floor(hours / 24)} d ${hours % 24} h`
}

/** A percentage that never claims more than is known: a started allowance is not 0, an unspent one not 100. */
export function usedText(percent: number): string {
  if (percent > 0 && percent < 1) {
    return '<1%'
  }

  return `${percent < 100 ? Math.min(99, Math.round(percent)) : 100}%`
}

/** The other side of `usedText`: both together are always 100, and a started allowance is never 100% left. */
export function leftText(percent: number): string {
  if (percent > 0 && percent < 1) {
    return '99%'
  }

  return percent > 99 && percent < 100 ? '<1%' : `${100 - Math.min(100, Math.round(Math.max(0, percent)))}%`
}

const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0)

/** "Resets tomorrow at 17:00": a weekday within the week, a date after it. */
export function resetWords(at: number, now: number): string {
  if (!(at > now)) {
    return ''
  }

  const date = new Date(at)
  // Rounded, because a day on which the clocks change is not 24 hours long.
  const days = Math.round((startOfDay(at) - startOfDay(now)) / 86_400_000)

  if (days > 6) {
    return `Resets on ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`
  }

  const day = ['today', 'tomorrow'][days] ?? `on ${date.toLocaleDateString('en-GB', { weekday: 'long' })}`

  return `Resets ${day} at ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

/** The part of a limit that says how much of it is left. */
function remaining(percent: number, used: string, at: number, now: number) {
  const left = leftText(percent)

  return {
    left: 1 - Math.min(1, percent / 100),
    leftText: left,
    words: [`${left} left`, `${used} used`, resetWords(at, now)].filter(Boolean).join('. ')
  }
}

const stateOf = (percent: number): PlanLimit['state'] =>
  percent >= CRITICAL ? 'critical' : percent >= WARNING ? 'warning' : 'ok'

function resetText(at: number, now: number, format: Intl.DateTimeFormatOptions): string {
  return at > now ? `Starts over ${new Date(at).toLocaleString('en-GB', format)}, ${untilReset(at, now)}` : ''
}

export function planLimits(windows: readonly ProviderUsageWindow[], now: number): PlanLimit[] {
  return windows.map(({ label, resets_at, scope, used_percent }) => {
    const at = resets_at ? Date.parse(resets_at) : NaN
    // A window that has started over since the reading is empty again, whatever was read.
    const percent = at <= now ? 0 : Math.max(0, used_percent)
    const family = label.replace(/ week$/, '')
    const weekly = label === 'Current week'
    const used = usedText(percent)

    return {
      ...remaining(percent, used, at, now),
      detail: scope === 'model' ? `${family} models, this week` : weekly ? 'All models, this week' : 'This session',
      label: scope === 'model' ? family : weekly ? 'Claude' : 'Session',
      level: Math.min(1, percent / 100),
      resets: resetText(at, now, { hour: '2-digit', minute: '2-digit', weekday: 'long' }),
      scope: family === 'Fable' ? 'fable' : 'claude',
      state: stateOf(percent),
      used
    }
  })
}

export function copilotLimit(plan: NonNullable<PlanLimitsResult['copilot']>, now: number): PlanLimit {
  const at = plan.resets_at ? Date.parse(plan.resets_at) : NaN
  const over = at <= now
  const percent = over ? 0 : plan.used_percent
  const count = (value: number) => Math.round(value).toLocaleString('en-US')
  const used = percent > 100 ? `${Math.round(percent)}%` : usedText(percent)

  return {
    ...remaining(percent, used, at, now),
    detail: `${count(over ? 0 : plan.used)} of ${count(plan.included)} ${plan.unit}, this month`,
    label: 'Copilot',
    level: Math.min(1, percent / 100),
    resets: resetText(at, now, { day: 'numeric', month: 'long' }),
    scope: 'copilot',
    state: stateOf(percent),
    used
  }
}

export function allLimits(read: null | PlanLimitsResult, now: number): PlanLimit[] {
  return read ? [...planLimits(read.windows, now), ...(read.copilot ? [copilotLimit(read.copilot, now)] : [])] : []
}
