import { useEffect, useState } from 'react'

const pad = (value: number) => String(value).padStart(2, '0')

/** The window's clock, bottom right. A digit that changes rolls in; the rest never move. */
export function StudioClock() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer = 0

    // Re-armed against the wall clock each time, so it never drifts off the second.
    const tick = () => {
      setNow(new Date())
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000))
    }

    timer = window.setTimeout(tick, 1000 - (Date.now() % 1000))

    return () => window.clearTimeout(timer)
  }, [])

  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`

  return (
    <time
      className="studio-clock"
      dateTime={now.toISOString()}
      title={now.toLocaleDateString(undefined, { day: 'numeric', month: 'long', weekday: 'long', year: 'numeric' })}
    >
      <span className="studio-clock-date">
        {now.toLocaleDateString(undefined, { day: 'numeric', month: 'short', weekday: 'short' })}
      </span>
      <span>
        {[...time].map((digit, index) => (
          <span className="studio-clock-digit" key={`${index}${digit}`}>
            {digit}
          </span>
        ))}
      </span>
    </time>
  )
}
