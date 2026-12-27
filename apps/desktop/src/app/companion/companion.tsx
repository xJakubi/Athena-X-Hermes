import './companion.css'

import { useStore } from '@nanostores/react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'
import { useRouteOverlayActive } from '@/app/hooks/use-route-overlay-active'
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { notify } from '@/store/notifications'
import { isMainWindow } from '@/store/windows'

import { $companion, COMPANION_NAME, COMPANION_SIZES, type CompanionSize, setCompanion } from './companion-store'
import { type Life, type Line, startLife } from './life'

const SIZE_LABEL: Record<CompanionSize, string> = { large: 'Large', medium: 'Medium', small: 'Small' }

function hide() {
  setCompanion({ shown: false })
  notify({ kind: 'info', message: `${COMPANION_NAME} is hidden. Bring him back in Settings, Appearance.` })
}

function Menu() {
  const { cheeky, home, size, talks, wanders } = useStore($companion)

  return (
    <ContextMenuContent className="z-(--z-modal-popover)">
      <ContextMenuLabel>{COMPANION_NAME}</ContextMenuLabel>
      <ContextMenuCheckboxItem checked={wanders} onCheckedChange={on => setCompanion({ wanders: on })}>
        Wanders when nothing runs
      </ContextMenuCheckboxItem>
      <ContextMenuCheckboxItem checked={talks} onCheckedChange={on => setCompanion({ talks: on })}>
        Says something now and then
      </ContextMenuCheckboxItem>
      <ContextMenuCheckboxItem checked={cheeky} onCheckedChange={on => setCompanion({ cheeky: on })}>
        Sulks when you are angry
      </ContextMenuCheckboxItem>
      <ContextMenuSeparator />
      {(Object.keys(COMPANION_SIZES) as CompanionSize[]).toReversed().map(item => (
        <ContextMenuCheckboxItem
          checked={item === size}
          key={item}
          onCheckedChange={() => setCompanion({ size: item })}
        >
          {SIZE_LABEL[item]}
        </ContextMenuCheckboxItem>
      ))}
      <ContextMenuSeparator />
      <ContextMenuItem disabled={!home} onSelect={() => setCompanion({ home: null })}>
        Back to the top right
      </ContextMenuItem>
      <ContextMenuItem onSelect={hide}>Hide {COMPANION_NAME}</ContextMenuItem>
    </ContextMenuContent>
  )
}

function Robot({ still }: { still: boolean }) {
  const root = useRef<HTMLDivElement | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const over = useRef<HTMLCanvasElement | null>(null)
  const hit = useRef<HTMLDivElement | null>(null)
  const [life, setLife] = useState<Life | null>(null)
  const raised = useRouteOverlayActive()
  const [line, setLine] = useState<Line | null>(null)

  useEffect(() => {
    if (!root.current || !canvas.current || !over.current || !hit.current) {
      return
    }

    const started = startLife(
      { canvas: canvas.current, hit: hit.current, over: over.current, root: root.current },
      setLine,
      still
    )

    setLife(started)

    return () => started?.stop()
  }, [still])

  // Decoration to a screen reader: everything he acts out is already said elsewhere on the page.
  return (
    <div aria-hidden className="companion" data-raised={raised ? '' : undefined} ref={root}>
      <span className="companion-shelf" />
      <canvas ref={canvas} />
      <canvas ref={over} />
      <ContextMenu onOpenChange={open => life?.hold(open)}>
        <ContextMenuTrigger asChild>
          <div className="companion-body" ref={hit} />
        </ContextMenuTrigger>
        <Menu />
      </ContextMenu>
      <AnimatePresence>
        {line && (
          <motion.p
            animate={{ opacity: 1, scale: 1 }}
            className="companion-line"
            data-side={line.side}
            exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.14 } }}
            initial={{ opacity: 0, scale: 0.6 }}
            key={line.text}
            transition={{ damping: 18, stiffness: 420, type: 'spring' }}
          >
            {line.text}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Wall-E: the robot who lives at the top right and does what the app does. One per app, in the main window. */
export function Companion() {
  const { shown } = useStore($companion)
  const still = useAnimationsDisabled()

  return shown && isMainWindow() ? <Robot key={String(still)} still={still} /> : null
}
