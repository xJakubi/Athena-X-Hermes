import { AnimatePresence, motion } from 'motion/react'
import { type CSSProperties, type PointerEvent, useMemo, useRef, useState } from 'react'

import type { MetalHandle } from '@/app/metal/metal-surface'

import { type ActivityCalendar, dayOf, levelScale, monthMarks, placeDays, type PlacedDay } from './activity'
import { ActivityPlates } from './activity-plates'

const count = (value: number, one: string, many: string) => `${value.toLocaleString()} ${value === 1 ? one : many}`

function describeDay(day: PlacedDay): string {
  const parts = [
    day.github ? count(day.github, 'contribution', 'contributions') : null,
    day.hermes ? count(day.hermes, 'message to Hermes', 'messages to Hermes') : null
  ].filter(Boolean)

  return parts.length ? parts.join(', ') : 'Nothing'
}

/**
 * A year of days as metal plates. GitHub is the silver of the plate, Hermes the light inside it, so one plate shows
 * both. Pressing a total hides or shows its layer. The cells under the metal answer the pointer, and are the calendar
 * itself where there is no WebGL.
 */
export function ActivityCalendarView({ calendar }: { calendar: ActivityCalendar }) {
  const [hidden, setHidden] = useState<{ github?: boolean; hermes?: boolean }>({})
  const [over, setOver] = useState<{ day: PlacedDay; x: number; y: number } | null>(null)
  const under = useRef(-1)
  const metal = useRef<MetalHandle | null>(null)
  const { days, github, hermes } = calendar

  const placed = useMemo(() => {
    const silver = levelScale(days.map(day => day.github ?? 0))
    const light = levelScale(days.map(day => day.hermes))

    return placeDays(days).map(day => ({ ...day, light: light(day.hermes), silver: silver(day.github ?? 0) }))
  }, [days])

  const months = useMemo(() => monthMarks(placed), [placed])
  const columns = placed.at(-1)?.column ?? 53

  const point = (event: PointerEvent<HTMLElement>) => {
    const cell = event.target as HTMLElement
    const index = Number(cell.dataset.index ?? -1)
    const day = placed[index]

    // Between two plates the last one stays up.
    if (day && index !== under.current) {
      under.current = index
      metal.current?.wake()
      setOver({ day, x: cell.offsetLeft + cell.offsetWidth / 2, y: cell.offsetTop })
    }
  }

  const leave = () => {
    under.current = -1
    metal.current?.wake()
    setOver(null)
  }

  // Hundreds of cells that do not change while the pointer moves over them.
  const cells = useMemo(
    () =>
      placed.map((day, index) => (
        <i
          data-github={day.silver}
          data-hermes={day.light}
          data-index={index}
          key={day.date}
          style={{ '--wave': day.column + day.row, gridArea: `${day.row + 1} / ${day.column}` } as CSSProperties}
        />
      )),
    [placed]
  )

  return (
    <section aria-label="Activity in the last year" className="activity">
      <header>
        <button
          aria-pressed={!hidden.github}
          data-layer="github"
          disabled={!github.login}
          onClick={() => setHidden({ ...hidden, github: !hidden.github })}
          type="button"
        >
          <b>{github.login ? github.total.toLocaleString() : '–'}</b> GitHub contributions
        </button>
        <button
          aria-pressed={!hidden.hermes}
          data-layer="hermes"
          onClick={() => setHidden({ ...hidden, hermes: !hidden.hermes })}
          type="button"
        >
          <b>{hermes.total.toLocaleString()}</b> messages to Hermes
        </button>
        {github.error && <span role="alert">{github.error}</span>}
      </header>
      <div
        className="activity-grid"
        data-hide-github={hidden.github ? '' : undefined}
        data-hide-hermes={hidden.hermes ? '' : undefined}
        onPointerLeave={leave}
        onPointerOver={point}
        style={{ '--columns': columns } as CSSProperties}
      >
        {months.map(month => (
          <small key={`${month.label}${month.column}`} style={{ gridColumn: `${month.column} / span 3` }}>
            {month.label}
          </small>
        ))}
        {cells}
        <ActivityPlates columns={columns} days={placed} handle={metal} hidden={hidden} over={under} />
        <AnimatePresence>
          {over && (
            <motion.div
              animate={{ opacity: 1, scale: 1, x: over.x, y: over.y }}
              className="activity-tip"
              exit={{ opacity: 0, scale: 0.9 }}
              initial={{ opacity: 0, scale: 0.9, x: over.x, y: over.y }}
              key="tip"
              role="status"
              transition={{ damping: 32, stiffness: 520, type: 'spring' }}
            >
              <span>
                <b>{describeDay(over.day)}</b>
                {dayOf(over.day.date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', weekday: 'long' })}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  )
}
