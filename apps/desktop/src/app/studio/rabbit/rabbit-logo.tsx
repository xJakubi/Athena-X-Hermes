import { useStore } from '@nanostores/react'
import { useEffect, useRef } from 'react'

import { useAnimationsDisabled } from '@/hooks/use-animations-disabled'
import { useWingInk } from '@/lib/wing-breeze/portal-ink'

import { advance, createMotion, stillFor, TOP_SPEED } from './motion'
import { createRabbitRenderer } from './renderer'
import { EAR, EYE, FRAME, mirrored, type Point } from './shape'
import { $hermesWorks } from './works'

const LONGEST_STEP = 0.05

const points = (shape: readonly Point[]) => shape.map(point => point.join(',')).join(' ')

/** What the loop outside React reads, and how to tell it that something changed. */
interface Live {
  ink: string
  wake: () => void
  works: boolean
}

function run(host: HTMLElement, live: Live, still: boolean): () => void {
  // A canvas of its own for every run: one that gave its context back cannot be drawn on again.
  const canvas = document.createElement('canvas')
  const renderer = createRabbitRenderer(canvas)

  if (!renderer) {
    return () => undefined
  }

  const motion = createMotion()
  let frame = 0
  let timer = 0
  let last = 0

  const paint = () => {
    renderer.setInk(live.ink)
    renderer.draw(motion)
  }

  const tick = (now: number) => {
    advance(motion, Math.min(LONGEST_STEP, (now - last) / 1000), live.works)
    last = now
    renderer.draw(motion)
    next()
  }

  const start = () => {
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  // At rest nothing runs: a timer brings him back for the next twitch.
  const next = () => {
    const pause = stillFor(motion, live.works)

    if (pause === 0) {
      frame = requestAnimationFrame(tick)
    } else {
      timer = window.setTimeout(() => {
        motion.rest = 0
        start()
      }, pause * 1000)
    }
  }

  const stop = () => {
    cancelAnimationFrame(frame)
    window.clearTimeout(timer)
  }

  live.wake = () => {
    stop()

    if (still) {
      motion.lit = live.works
      paint()
    } else {
      paint()
      start()
    }
  }

  const fit = () => {
    const side = Math.round(host.clientWidth * Math.min(2, window.devicePixelRatio || 1))

    if (side > 0 && side !== canvas.width) {
      renderer.resize(side)
      paint()
    }
  }

  const lost = () => {
    stop()
    delete host.dataset.live
    canvas.remove()
  }

  const watch = new ResizeObserver(fit)

  canvas.addEventListener('webglcontextlost', lost)
  host.append(canvas)
  host.dataset.live = ''
  fit()
  watch.observe(host)
  live.wake()

  return () => {
    live.wake = () => undefined
    canvas.removeEventListener('webglcontextlost', lost)
    watch.disconnect()
    lost()
    renderer.dispose()
  }
}

/** The mark. While `works` he races: his eyes light up, his ears fold back and the picture tears. The flat drawing is
 *  the logo until the canvas is up, and wherever it cannot run. */
export function RabbitLogo({ works }: { works: boolean }) {
  const host = useRef<HTMLSpanElement | null>(null)
  const live = useRef<Live>({ ink: '#fff', wake: () => undefined, works })
  const still = useAnimationsDisabled()
  const ink = useWingInk(host)

  useEffect(() => (host.current ? run(host.current, live.current, still) : undefined), [still])

  useEffect(() => {
    live.current.ink = ink
    live.current.works = works
    live.current.wake()
  }, [ink, works])

  return (
    <span aria-hidden className="studio-logo" data-works={works ? TOP_SPEED : undefined} ref={host}>
      <svg viewBox={`${FRAME.left} ${FRAME.top} ${FRAME.side} ${FRAME.side}`}>
        {[EAR, mirrored(EAR)].map((ear, index) => (
          <polygon fill="currentColor" key={index} points={points(ear)} />
        ))}
        {[EYE, mirrored(EYE)].map((eye, index) => (
          <polygon className="studio-logo-eye" key={index} points={points(eye)} />
        ))}
      </svg>
    </span>
  )
}

/** The logo of the app: he races whenever Hermes works, in any chat. */
export const StudioLogo = () => <RabbitLogo works={useStore($hermesWorks)} />
