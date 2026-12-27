import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import type { ActivityCalendar } from './activity'
import { ActivityCalendarView } from './activity-calendar'

const CALENDAR: ActivityCalendar = {
  days: [
    { date: '2026-12-01', github: 3, hermes: 1 },
    { date: '2026-12-02', github: 0, hermes: 0 }
  ],
  from: '2026-12-01',
  github: { error: null, fetched_at: 1, login: 'octocat', total: 3 },
  hermes: { total: 1 },
  to: '2026-12-02'
}

afterEach(cleanup)

const cells = (view: { container: HTMLElement }) => [...view.container.querySelectorAll('.activity-grid > i')]

it('says what a day holds when the pointer is on its plate', () => {
  const view = render(<ActivityCalendarView calendar={CALENDAR} />)
  const [busy, empty] = cells(view)

  fireEvent.pointerOver(busy!)
  expect(screen.getByRole('status').textContent).toContain('3 contributions, 1 message to Hermes')

  fireEvent.pointerOver(empty!)
  expect(screen.getByRole('status').textContent).toContain('Nothing')
})

it('keeps the days as cells under the metal, and both layers can be hidden', () => {
  const view = render(<ActivityCalendarView calendar={CALENDAR} />)
  const grid = view.container.querySelector<HTMLElement>('.activity-grid')!

  expect(cells(view)).toHaveLength(2)
  // No WebGL here: the canvas says so, and the cells are the calendar.
  expect(view.container.querySelector('.activity-plates')?.hasAttribute('data-flat')).toBe(true)

  fireEvent.click(screen.getByRole('button', { name: /GitHub contributions/ }))
  expect(grid.dataset.hideGithub).toBe('')
  expect(grid.dataset.hideHermes).toBeUndefined()

  fireEvent.click(screen.getByRole('button', { name: /messages to Hermes/ }))
  expect(grid.dataset.hideHermes).toBe('')
})
