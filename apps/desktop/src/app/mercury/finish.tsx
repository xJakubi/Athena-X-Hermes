import './finish.css'

import { AnimatePresence, motion } from 'motion/react'
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'
import type { Paint, Rgba } from '@/app/metal/engine'
import { MetalSurface } from '@/app/metal/metal-surface'
import { box, CORNER } from '@/app/metal/shapes'
import { easeOut, Spring } from '@/app/metal/spring'
import { onGatewayEvent } from '@/contrib/events'

import { type Agents, createTally, type Score, type ScoreFigure, scoreFigures, SETTLE_MS } from './score'

const COUNT_S = 1.1
const SHOWN_MS = 5200
const RINGS = 4
const RING_S = 1.5
const RING_APART_S = 0.17
/** How far the rings run out past the message box. */
const REACH_PX = 170
const CLEAR: Rgba = [0, 0, 0, 0]

/** The score of the job that just ended, for as long as it is shown. */
function useScore(sessionId: null | string, agents: Agents) {
  const [score, setScore] = useState<null | Score>(null)
  const latest = useRef(agents)

  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- latest callbacks, read when the job ends
  useEffect(() => {
    latest.current = agents
  })

  useEffect(() => {
    let timer = 0

    const tally = createTally({
      countSince: since => latest.current.countSince(since),
      working: () => latest.current.working()
    })

    const off = onGatewayEvent('*', event => {
      if (!sessionId || event.session_id !== sessionId || event.replayed) {
        return
      }

      const next = tally(event.type, event.payload, Date.now())

      if (next === undefined) {
        return
      }

      window.clearTimeout(timer)
      setScore(null)

      if (next) {
        timer = window.setTimeout(
          () => {
            setScore(next)
            timer = window.setTimeout(() => setScore(null), SHOWN_MS)
          },
          next.agents ? SETTLE_MS : 0
        )
      }
    })

    return () => {
      off()
      window.clearTimeout(timer)
      setScore(null)
    }
  }, [sessionId])

  return score
}

/** Writes its own node while it counts, so counting costs React nothing. */
function Figure({ figure, still }: { figure: ScoreFigure; still: boolean }) {
  const host = useRef<HTMLElement>(null)

  useEffect(() => {
    const node = host.current

    if (!node || still) {
      return
    }

    const began = performance.now()
    let handle = 0

    const count = () => {
      const share = (performance.now() - began) / 1000 / COUNT_S
      node.textContent = figure.at(easeOut(share))

      if (share < 1) {
        handle = requestAnimationFrame(count)
      }
    }

    count()

    return () => cancelAnimationFrame(handle)
  }, [figure, still])

  return (
    <div>
      <dt>{figure.label}</dt>
      <dd ref={host}>{figure.at(1)}</dd>
    </div>
  )
}

function Board({ score }: { score: Score }) {
  const still = useAnimationsDisabled()
  const [figures] = useState(() => scoreFigures(score))
  const [flash] = useState(() => Object.assign(new Spring(1.5, 14, 6), { to: 0.12 }))

  const paint = ({ draw, dt, height, width }: Paint) => {
    const lit = flash.step(dt)
    draw([box(width / 2, height / 2, width / 2, height / 2, { lit, rim: 2.8 })])

    return !flash.resting
  }

  return (
    <dl className="score-board">
      <MetalSurface painter={paint} />
      {figures.map(figure => (
        <Figure figure={figure} key={figure.label} still={still} />
      ))}
    </dl>
  )
}

/** Rings of light that run out from the message box and fade. */
function Echo({ dock }: { dock: RefObject<HTMLElement | null> }) {
  const [place, setPlace] = useState<null | { height: number; left: number; top: number; width: number }>(null)
  const [clock] = useState(() => ({ age: 0 }))

  useLayoutEffect(() => {
    const outer = dock.current?.closest<HTMLElement>('[data-slot="composer-dock"]')
    const box_ = outer?.querySelector('[data-slot="composer-surface"]')?.getBoundingClientRect()
    const origin = outer?.getBoundingClientRect()

    if (box_ && origin) {
      setPlace({
        height: box_.height,
        left: box_.left - origin.left,
        top: origin.bottom - box_.bottom,
        width: box_.width
      })
    }
  }, [dock])

  const paint = ({ draw, dt, height, width }: Paint) => {
    clock.age += Number.isFinite(dt) ? dt : RING_S * 3

    for (let ring = 0; ring < RINGS; ring += 1) {
      const share = (clock.age - ring * RING_APART_S) / RING_S

      if (share > 0 && share < 1) {
        const out = easeOut(share) * REACH_PX * (1 - ring * 0.14)

        draw(
          [
            box(width / 2, height / 2, width / 2 + out * 0.8, height / 2 + out * 0.62, {
              lit: 1.3,
              r: CORNER + out * 0.06,
              rim: 2.6 * (1 - share) + 0.5
            })
          ],
          { alpha: (1 - share) ** 1.5, face: CLEAR, halo: 1.6 }
        )
      }
    }

    return clock.age < RING_S + RINGS * RING_APART_S
  }

  return (
    place && (
      <div
        aria-hidden
        className="finish-echo"
        style={{ bottom: place.top, height: place.height, left: place.left, width: place.width }}
      >
        <MetalSurface pad={REACH_PX} painter={paint} />
      </div>
    )
  )
}

interface FinishProps {
  agents: Agents
  sessionId: null | string
}

/** The moment a job is done, its agents included: what it took counts up above the message box while a wave runs out from it. */
export function Finish({ agents, sessionId }: FinishProps) {
  const score = useScore(sessionId, agents)
  const host = useRef<HTMLDivElement>(null)

  return (
    <div ref={host} role="status">
      <AnimatePresence>
        {score && (
          <motion.div
            animate={{ height: 'auto', opacity: 1 }}
            className="finish"
            exit={{ height: 0, opacity: 0, transition: { damping: 34, stiffness: 260, type: 'spring' } }}
            initial={{ height: 0, opacity: 0 }}
            key="score"
            transition={{ damping: 17, delay: 0.15, stiffness: 190, type: 'spring' }}
          >
            <Board score={score} />
          </motion.div>
        )}
      </AnimatePresence>
      {score && <Echo dock={host} />}
    </div>
  )
}
