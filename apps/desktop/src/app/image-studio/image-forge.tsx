import { useEffect, useRef, useState } from 'react'

import { FrostGlass, type FrostHandle } from '@/app/frost/frost-glass'
import { previewLayer } from '@/app/frost/layers'
import type { Painter } from '@/app/metal/engine'
import { MetalSurface } from '@/app/metal/metal-surface'
import { box, CORNER } from '@/app/metal/shapes'
import { Spring } from '@/app/metal/spring'

import type { GlassState } from './image-glass'
import { decodeImage } from './image-src'
import type { ImageJob } from './images-store'

/** The metal edge of the frame. It lights up with every preview and dims again. */
function Rim({ beats }: { beats: number }) {
  const [motion] = useState(() => ({ beats, light: new Spring(0.15, 26, 9) }))

  const paint: Painter = ({ draw, dt, height, width }) => {
    const { light } = motion

    if (motion.beats !== beats) {
      motion.beats = beats
      light.value = 0.8
    }

    light.step(dt)
    draw([box(width / 2, height / 2, width / 2 + 3, height / 2 + 3, { lit: light.value, r: CORNER + 3, rim: 2.4 })], {
      face: [0, 0, 0, 0],
      halo: 0.5
    })

    return !light.resting
  }

  // Not further than the page's own padding, or the page would scroll sideways.
  return <MetalSurface pad={28} painter={paint} />
}

interface ImageForgeProps {
  /** The glass is gone: nothing of it is drawn any more. */
  onDone: () => void
  phase: Exclude<GlassState['phase'], 'gone'>
  preview: ImageJob['preview']
  /** The finished picture stands under the glass. */
  ready: boolean
}

/** The image being made, behind frosted glass. Only what really arrives shows through it. */
export function ImageForge({ onDone, phase, preview, ready }: ImageForgeProps) {
  const glass = useRef<FrostHandle | null>(null)
  const place = useRef<HTMLSpanElement | null>(null)
  const count = preview?.count ?? 0
  const src = preview?.src

  useEffect(() => {
    if (!src) {
      return
    }

    let stale = false

    // A preview that cannot be read is skipped; the next one or the picture itself takes its place.
    void decodeImage(src).then(
      image => !stale && glass.current?.preview(previewLayer(image)),
      () => undefined
    )

    return () => {
      stale = true
    }
  }, [count, src])

  useEffect(() => {
    if (phase === 'dark') {
      glass.current?.leave()
    } else if (phase === 'finishing' && ready) {
      const frame = place.current?.closest('.image-frame')
      glass.current?.finish([...(frame?.querySelectorAll<HTMLImageElement>('.image-results img') ?? [])])
    }
  }, [phase, ready])

  return (
    <FrostGlass handle={glass} onDone={onDone}>
      <span hidden ref={place} />
      <Rim beats={count + (phase === 'finishing' && ready ? 1 : 0)} />
    </FrostGlass>
  )
}
