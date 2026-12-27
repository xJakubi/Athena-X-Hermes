import { type RefObject, useEffect, useRef, useState } from 'react'

import type { Paint, Rgba } from '@/app/metal/engine'
import { type MetalHandle, MetalSurface } from '@/app/metal/metal-surface'
import { clamp, lerp, Spring } from '@/app/metal/spring'

const LOBES = 5
const SWELL_EVERY_S = 1.4

interface Drop {
  look: [number, number]
  next: number
  swells: Spring[]
}

const createDrop = (): Drop => ({
  look: [0, 0],
  next: 0,
  swells: Array.from({ length: LOBES }, () => new Spring(0, 34, 4))
})

/** Where the pointer is and whether it is held, as the drop sees it. Null while it is outside the window. */
interface Hand {
  held: boolean
  x: number
  y: number
}

function useHand(host: RefObject<HTMLElement | null>): RefObject<Hand | null> {
  const hand = useRef<Hand | null>(null)

  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- pointer position, written by DOM events and read per frame
  useEffect(() => {
    const follow = (event: PointerEvent) => {
      const box = host.current?.getBoundingClientRect()

      if (box) {
        hand.current = {
          // Only a press on the empty ground swells it: buttons and the message box keep their own meaning.
          held: event.buttons === 1 && event.target instanceof Element && !event.target.closest('button, a, [role]'),
          x: event.clientX - box.left,
          y: event.clientY - box.top
        }
      }
    }

    const leave = () => (hand.current = null)
    const options = { passive: true } as const
    window.addEventListener('pointermove', follow, options)
    window.addEventListener('pointerdown', follow, options)
    window.addEventListener('pointerup', follow, options)
    document.documentElement.addEventListener('pointerleave', leave)

    return () => {
      window.removeEventListener('pointermove', follow)
      window.removeEventListener('pointerdown', follow)
      window.removeEventListener('pointerup', follow)
      document.documentElement.removeEventListener('pointerleave', leave)
    }
  }, [host])

  return hand
}

/** One large drop of metal that looks at the pointer, breathes, and swells while the pointer is held down. */
export function LivingDrop() {
  const host = useRef<HTMLDivElement>(null)
  const surface = useRef<MetalHandle | null>(null)
  const hand = useHand(host)
  const [drop] = useState(createDrop)

  const paint = ({ drops, dt, height, time, width }: Paint) => {
    const size = Math.min(height, width * 0.8)
    const near = hand.current
    const dx = near ? clamp((near.x - width / 2) / 420, -1, 1) : Math.sin(time * 0.4) * 0.5
    const dy = near ? clamp((height / 2 - near.y) / 340, -1, 1) : Math.cos(time * 0.5) * 0.3
    const ease = Number.isFinite(dt) ? Math.min(1, dt * 3) : 1
    const held = near?.held ?? false

    drop.look = [lerp(drop.look[0], dx * 0.5, ease), lerp(drop.look[1], dy * -0.4, ease)]

    if (time > drop.next) {
      drop.next = time + SWELL_EVERY_S
      drop.swells[Math.floor(Math.random() * LOBES)]!.speed += 3
    }

    const balls: Rgba[] = [[0, 0, 0, 0.82]]

    drop.swells.forEach((swell, index) => {
      swell.to = held ? 0.5 : 0
      swell.step(dt)
      const angle = (index * Math.PI * 2) / LOBES + time * 0.3
      const reach = 0.3 + Math.abs(swell.value) * 1.1
      balls.push([
        Math.cos(angle) * reach + dx * 0.14,
        Math.sin(angle) * reach + dy * 0.14,
        Math.sin(angle * 2) * 0.3,
        0.44
      ])
    })
    drops([(width - size * 1.24) / 2, (height - size) / 2, size * 1.24, size], balls, {
      beat: held ? 1 : 0.2,
      k: 0.5,
      look: drop.look,
      rough: 0.5
    })

    return true
  }

  return (
    <div className="living-drop" ref={host}>
      <MetalSurface handle={surface} pad={0} painter={paint} />
    </div>
  )
}
