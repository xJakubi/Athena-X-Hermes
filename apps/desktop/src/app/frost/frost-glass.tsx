import './frost.css'

import { type ReactNode, type RefObject, useEffect, useImperativeHandle, useRef, useState } from 'react'

import { useAnimationsDisabled } from '@/hooks/use-animations-disabled'

import { createPane, Glass, type Pane } from './frost-renderer'
import { type Layer, shownLayer } from './layers'

/** The fade of `.frost` in frost.css. */
const LEAVE_MS = 420

export interface FrostHandle {
  /** The finished pictures stand under the glass: it clears and goes. */
  finish: (images: readonly HTMLImageElement[]) => void
  /** There will be no picture: the glass just goes. */
  leave: () => void
  preview: (layer: Layer) => void
}

interface FrostGlassProps {
  children?: ReactNode
  /** One that is already clearing, from a page that was built anew. */
  glass?: Glass
  handle: RefObject<FrostHandle | null>
  /** The glass is gone: nothing of it is drawn any more. */
  onDone: () => void
}

/**
 * Frosted glass over its positioned host while a picture is being made. Lights wander behind it, a preview shows
 * through it, and only the finished picture clears it.
 */
export function FrostGlass({ children, glass: given, handle, onDone }: FrostGlassProps) {
  const [glass] = useState(() => given ?? new Glass())
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const pane = useRef<null | Pane>(null)
  const still = useAnimationsDisabled()
  const [over, setOver] = useState(false)

  useImperativeHandle(handle, () => {
    const arrive = (layer: Layer, last: boolean) => {
      if (pane.current) {
        pane.current.arrive(layer, last)
      } else if (last) {
        setOver(true)
      }
    }

    return {
      finish: images => canvas.current && arrive(shownLayer(canvas.current, images), true),
      leave: () => setOver(true),
      preview: layer => arrive(layer, false)
    }
  }, [])

  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- the ref holds the running pane, not a mirrored value
  useEffect(() => {
    const made = canvas.current && createPane(canvas.current, glass, still, () => setOver(true))
    pane.current = made
    canvas.current?.toggleAttribute('data-flat', !made)

    return () => {
      pane.current = null
      made?.dispose()
    }
  }, [glass, still])

  useEffect(() => {
    if (over) {
      const timer = window.setTimeout(onDone, still ? 0 : LEAVE_MS)

      return () => window.clearTimeout(timer)
    }
  }, [onDone, over, still])

  return (
    <div aria-hidden className="frost" data-over={over ? '' : undefined}>
      {children}
      <canvas ref={canvas} />
    </div>
  )
}
