import { useCallback, useEffect, useRef, useState } from 'react'

import type { Paint, Rgba } from '@/app/metal/engine'
import { type MetalHandle, MetalSurface } from '@/app/metal/metal-surface'
import { box, segment } from '@/app/metal/shapes'
import { lerp, Spring } from '@/app/metal/spring'

const SLOT: Rgba = [0.03, 0.032, 0.04, 1]
const BLOCK: Rgba = [0.3, 0.33, 0.39, 1]

/** A switch's inside: a block of metal that slides along its slot and lights up when it is on. Sits in the switch itself. */
export function SwitchBlock() {
  const host = useRef<HTMLSpanElement>(null)
  const surface = useRef<MetalHandle | null>(null)
  const [slide] = useState(() => new Spring(-1, 190, 17))

  // Radix writes the state on the switch, whether its owner controls it or not.
  useEffect(() => {
    const control = host.current?.parentElement

    if (!control) {
      return
    }

    const watch = new MutationObserver(() => surface.current?.wake())
    watch.observe(control, { attributeFilter: ['data-state'] })

    return () => watch.disconnect()
  }, [])

  const paint = useCallback(
    ({ draw, dt, height, width }: Paint) => {
      const on = host.current?.parentElement?.dataset.state === 'checked' ? 1 : 0
      slide.to = on

      // The first picture shows the state, it does not slide into it.
      const share = slide.value < 0 ? slide.set(on) : slide.step(dt)
      const [middle, half] = [height / 2, height / 2 - 1.5]
      const x = lerp(half + 1.5, width - half - 1.5, share)
      const mark = half * 0.42

      draw([box(width / 2, middle, width / 2, middle, { lit: share * 0.35, rim: height / 6 })], { face: SLOT })
      draw([box(x, middle, half, half, { lit: share * 0.7, r: 3, rim: half * 0.32 })], { face: BLOCK, halo: 0.6 })
      draw(
        [
          segment([x, middle - mark], [x, middle + mark], Math.max(0.7, half * 0.11), undefined, {
            lit: 0.3 + share * 0.9
          })
        ],
        {
          halo: share * 0.6
        }
      )

      return !slide.resting
    },
    [slide]
  )

  return (
    <span aria-hidden className="switch-block" ref={host}>
      <MetalSurface handle={surface} pad={8} painter={paint} />
    </span>
  )
}
