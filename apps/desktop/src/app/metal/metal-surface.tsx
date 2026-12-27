import './metal.css'

import { type RefObject, useEffect, useImperativeHandle, useRef } from 'react'

import { useAnimationsDisabled } from '@/hooks/use-animations-disabled'
import { cn } from '@/lib/utils'

import { createSurface, type Painter, type Surface } from './engine'

export interface MetalHandle {
  wake: () => void
}

interface MetalSurfaceProps {
  className?: string
  /** For waking it from outside React: a pointer that moved, an event that came in. */
  handle?: RefObject<MetalHandle | null>
  /** How far it may draw past its host, for glow and overshoot. */
  pad?: number
  painter: Painter
}

/**
 * Metal behind or over its host, which needs `position: relative`. The painter runs once after every render and then
 * for as long as it says something moves. `data-flat` marks a machine without WebGL, for a plain look in CSS.
 */
export function MetalSurface({ className, handle, pad = 16, painter }: MetalSurfaceProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const surface = useRef<null | Surface>(null)
  const still = useAnimationsDisabled()

  useImperativeHandle(handle, () => ({ wake: () => surface.current?.wake() }), [])

  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- the ref holds the surface, not a mirrored value
  useEffect(() => {
    const element = canvas.current

    if (!element) {
      return
    }

    const made = createSurface(element, () => false, pad, still)
    surface.current = made
    element.toggleAttribute('data-flat', made === null)

    return () => {
      surface.current = null
      made?.dispose()
    }
  }, [pad, still])

  // After the effect above, so a surface made in this pass gets its painter too.
  useEffect(() => surface.current?.setPainter(painter))

  return (
    <canvas
      aria-hidden
      className={cn('metal-surface', className)}
      ref={canvas}
      style={{ height: `calc(100% + ${pad * 2}px)`, inset: -pad, width: `calc(100% + ${pad * 2}px)` }}
    />
  )
}
