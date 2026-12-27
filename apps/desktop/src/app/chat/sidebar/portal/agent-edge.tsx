import './agent-edge.css'

import { useEffect, useRef, useState } from 'react'

import { metalWorks } from '../../../metal/engine'
import { type MetalHandle, MetalSurface } from '../../../metal/metal-surface'

import { createEdge, rgbOf } from './agent-edge-motion'

/** Room for the glow around the card. */
const PAD = 14

interface AgentEdgeProps {
  /** The agent's colour, `#rrggbb`. */
  color: string
  live: boolean
  selected: boolean
}

/** Goes first into the agent's card and lies behind what is in it. */
export function AgentEdge({ color, live, selected }: AgentEdgeProps) {
  const [works] = useState(metalWorks)
  const [edge] = useState(createEdge)
  const host = useRef<HTMLSpanElement>(null)
  const surface = useRef<MetalHandle | null>(null)

  useEffect(() => {
    const card = host.current?.parentElement

    if (!card) {
      return
    }

    const enter = (event: PointerEvent) => {
      edge.enter(event.offsetX)
      surface.current?.wake()
    }

    const leave = () => {
      edge.leave()
      surface.current?.wake()
    }

    card.addEventListener('pointerenter', enter)
    card.addEventListener('pointerleave', leave)

    return () => {
      card.removeEventListener('pointerenter', enter)
      card.removeEventListener('pointerleave', leave)
    }
  }, [edge])

  return (
    <span aria-hidden className="portal-agent-edge" data-flat={works ? undefined : ''} ref={host}>
      {works ? (
        <MetalSurface
          handle={surface}
          pad={PAD}
          painter={paint => edge.frame({ live, own: rgbOf(color), selected }, paint)}
        />
      ) : null}
    </span>
  )
}
