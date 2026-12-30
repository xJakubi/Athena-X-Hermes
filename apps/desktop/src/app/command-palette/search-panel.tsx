import './search-panel.css'

import { useStore } from '@nanostores/react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { $commandPaletteOpen } from '@/store/command-palette'

import { metalWorks, type Paint, type Painter } from '../metal/engine'
import { type MetalHandle, MetalSurface } from '../metal/metal-surface'

import { createSlab, type Pour } from './search-metal'

/** The swing past the edge, a bulge and its glow. */
const PANEL_PAD = 64
const SLAB_PAD = 26
const CHOSEN = '[cmdk-item][data-selected="true"]'

interface SearchPanelProps {
  children: ReactNode
  onExited: () => void
  onOpenAutoFocus: (event: Event) => void
  /** Outlives this component, so opening again while it still pours out goes on from there. */
  pour: Pour
  /** Whatever it is made of, a new value lets the edge flow again. */
  stirredBy: string
}

/** Building the shaders can take a second. That belongs in a quiet moment after the start, not into the first Ctrl+K. */
export function useMetalReady(): void {
  useEffect(() => {
    if (typeof requestIdleCallback === 'undefined') {
      return
    }

    const idle = requestIdleCallback(() => void metalWorks(), { timeout: 8000 })

    return () => cancelIdleCallback(idle)
  }, [])
}

/** The surface of the search: a full-height panel of metal at the left edge. The page behind stays in view. */
export function SearchPanel({ children, onExited, onOpenAutoFocus, pour, stirredBy }: SearchPanelProps) {
  const open = useStore($commandPaletteOpen)
  const [works] = useState(metalWorks)
  const body = useRef<HTMLDivElement>(null)
  const surface = useRef<MetalHandle | null>(null)

  const [painter] = useState<Painter>(
    () => (paint: Paint) => pour.frame($commandPaletteOpen.get(), body.current, paint)
  )

  useLayoutEffect(() => {
    pour.stir()
    surface.current?.wake()
  }, [open, pour, stirredBy])

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="search-dim fixed inset-0 z-(--z-over-modal)" />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        // `no-drag`: the panel lies over the titlebar's drag band, which wins hit-testing over the DOM regardless of
        // z-index, so without it the search field would swallow clicks.
        className="search-panel fixed inset-y-0 left-0 z-(--z-over-modal-content) [-webkit-app-region:no-drag]"
        data-plain={works ? undefined : ''}
        // The close animation finishing is what retires this whole subtree: the CSS owns the duration, not a
        // hardcoded timer. Guarded on the content itself (descendants animate too) and on the closed state, so an
        // OPEN animation never unmounts the palette we just opened.
        onAnimationEnd={event => {
          if (event.target === event.currentTarget && event.currentTarget.dataset.state === 'closed') {
            onExited()
          }
        }}
        onOpenAutoFocus={onOpenAutoFocus}
      >
        {works && <MetalSurface handle={surface} pad={PANEL_PAD} painter={painter} />}
        <div className="search-body" ref={body}>
          {children}
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

/** Goes first into the list. Finds the chosen row in the page itself, so every kind of list in here gets it. */
export function SearchSlab() {
  const [works] = useState(metalWorks)
  const host = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLElement | null>(null)
  const surface = useRef<MetalHandle | null>(null)
  const [slab] = useState(createSlab)
  const [painter] = useState<Painter>(() => (paint: Paint) => slab.frame(row.current, host.current, paint))

  useLayoutEffect(() => {
    const list = host.current?.parentElement

    if (!list) {
      return
    }

    const look = () => {
      row.current = list.querySelector<HTMLElement>(CHOSEN)
      surface.current?.wake()
    }

    const rows = new MutationObserver(look)

    look()
    rows.observe(list, { attributeFilter: ['data-selected'], childList: true, subtree: true })

    return () => rows.disconnect()
  }, [])

  return works ? (
    <div aria-hidden className="search-slab" ref={host}>
      <MetalSurface handle={surface} pad={SLAB_PAD} painter={painter} />
    </div>
  ) : null
}
