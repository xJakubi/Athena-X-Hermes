/** The Profile page's calendar: GitHub and Hermes activity on one year of days. */
export interface ActivityDay {
  date: string
  /** Null when GitHub was not asked or did not answer. */
  github: null | number
  hermes: number
}

export interface ActivityCalendar {
  days: ActivityDay[]
  from: string
  github: { error: null | string; fetched_at: null | number; login: string; total: number }
  hermes: { total: number }
  to: string
}

export type Level = 0 | 1 | 2 | 3 | 4

/** Splits the days that had any activity into four equal groups, so one huge day cannot flatten the rest. */
export function levelScale(values: readonly number[]): (value: number) => Level {
  const active = values.filter(value => value > 0).sort((a, b) => a - b)
  const cut = (share: number) => active[Math.floor((active.length - 1) * share)] ?? 0
  const cuts = [cut(0.25), cut(0.5), cut(0.75)]

  return value => (value <= 0 ? 0 : ((1 + cuts.filter(limit => value > limit).length) as Level))
}

/** Local midnight of an ISO day: `new Date('2026-01-01')` is UTC and lands on the day before in the west. */
export function dayOf(date: string): Date {
  const [year, month, day] = date.split('-').map(Number)

  return new Date(year!, month! - 1, day)
}

export interface PlacedDay extends ActivityDay {
  column: number
  row: number
}

/** Weeks as columns, Sunday on top, as GitHub draws them. */
export function placeDays(days: readonly ActivityDay[]): PlacedDay[] {
  const offset = days.length ? dayOf(days[0]!.date).getDay() : 0

  return days.map((day, index) => ({
    ...day,
    column: Math.floor((index + offset) / 7) + 1,
    row: ((index + offset) % 7) + 1
  }))
}

/** The column each month starts in. A month needs three columns of its own to be written. */
export function monthMarks(days: readonly PlacedDay[], locale?: string): { column: number; label: string }[] {
  const marks: { column: number; label: string }[] = []

  for (const day of days) {
    const date = dayOf(day.date)

    if (date.getDate() === 1 || day === days[0]) {
      const last = marks.at(-1)

      if (last && day.column - last.column < 3) {
        marks.pop()
      }

      marks.push({ column: day.column, label: date.toLocaleDateString(locale, { month: 'short' }) })
    }
  }

  return marks
}
