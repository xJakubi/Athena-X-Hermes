import { describe, expect, it } from 'vitest'

import { type ActivityDay, dayOf, levelScale, monthMarks, placeDays } from './activity'

const days = (from: string, count: number): ActivityDay[] => {
  const start = dayOf(from)

  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    const pad = (value: number) => String(value).padStart(2, '0')

    return {
      date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
      github: 0,
      hermes: 0
    }
  })
}

describe('activity calendar', () => {
  it('spreads the levels over the active days, whatever the biggest one is', () => {
    const level = levelScale([0, 1, 2, 3, 4, 500])

    expect([0, 1, 2, 3, 4, 500].map(level)).toEqual([0, 1, 1, 2, 3, 4])
  })

  it('marks a year with one active day without inventing others', () => {
    const level = levelScale([0, 0, 7])

    expect([level(0), level(7)]).toEqual([0, 1])
  })

  it('puts Sunday on top and starts a new column every week', () => {
    // 2026-12-23 is a Wednesday.
    const placed = placeDays(days('2026-12-23', 6))

    expect(placed.map(day => [day.column, day.row])).toEqual([
      [1, 4],
      [1, 5],
      [1, 6],
      [1, 7],
      [2, 1],
      [2, 2]
    ])
  })

  it('fits 371 days in 53 or 54 columns', () => {
    expect(placeDays(days('2025-12-18', 371)).at(-1)!.column).toBeLessThanOrEqual(54)
  })

  it('drops the label of a month that has no room before the next', () => {
    const marks = monthMarks(placeDays(days('2026-01-28', 60)), 'en')

    expect(marks.map(mark => mark.label)).toEqual(['Feb', 'Mar'])
  })
})
