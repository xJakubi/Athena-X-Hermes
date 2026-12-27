import './live-windows.css'

import { memo, type MouseEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'
import { metalWorks, type Painter } from '@/app/metal/engine'
import { MetalSurface } from '@/app/metal/metal-surface'
import { ball } from '@/app/metal/shapes'
import { OverflowTip } from '@/components/ui/tooltip'
import type { SessionDotState } from '@/store/session-dot-state'
import { $sessionSubagentSummaryById } from '@/store/session-subagent-summary'
import { $subagentsBySession } from '@/store/subagents'
import { $todoProgressBySession } from '@/store/todos'
import { openSessionInNewWindow } from '@/store/windows'

import { scrollParent } from '../windowed-rows'

import { $runtimesByRow, onBeat, runtimeOf, trackOf } from './feed'
import { LIVE_BLOCK, reportHeight } from './heights'
import { LiveText } from './live-text'
import { Scene } from './scene'
import {
  agentNow,
  type LiveWindow,
  type Now,
  OWN,
  ownStep,
  plain,
  planShare,
  type Pointer,
  stepWindows,
  taskNow
} from './windows'

/** Text changes at most this often. */
const TEXT_MS = 125
/** An event is heard before the stores have taken it in. */
const SETTLE_MS = 20
/** Where an agent stands also changes with time alone (it left its last tool), so a working chat is read now and then. */
const REST_MS = 2000

const isWorking = (state: SessionDotState) => state === 'working' || state === 'stalled'

function readNow(rowId: string, state: SessionDotState, pointer: Pointer): Now {
  const runtimeId = runtimeOf(rowId)
  const summary = $sessionSubagentSummaryById.get()[rowId]
  const wall = Date.now()
  const known = (runtimeId && $subagentsBySession.get()[runtimeId]) || []
  // The roster has the last word on who still runs: an agent it no longer counts is over, whatever was heard last.
  const agents = known.map(agent => agentNow(agent, wall)).filter(agent => summary || !agent.active)
  const named = agents.some(agent => agent.active) ? agents : [...agents, ...(summary?.tasks ?? []).map(taskNow)]
  const active = isWorking(state)
  const track = trackOf(runtimeId)
  const activeCount = summary?.activeCount ?? 0

  return {
    activeCount,
    agents: named,
    own: {
      ...(active
        ? ownStep(track?.turn, performance.now() / 1000, activeCount)
        : plain(state === 'needs-input' ? 'Waiting for you' : track?.ended || 'Finished')),
      active,
      progress: planShare($todoProgressBySession.get()[rowId])
    },
    pointer
  }
}

function pointerOn(block: HTMLElement | null): Pointer {
  const area = block?.closest('.portal-sidebar') ?? scrollParent(block)

  return !area ? 'away' : area.matches(':active') ? 'down' : area.matches(':hover') ? 'over' : 'away'
}

interface WindowsProps {
  onOpenChat: (event: MouseEvent<HTMLElement>) => void
  /** The chat is over and the last window is shut. */
  onShut: () => void
  rowId: string
  scene: Scene
  state: SessionDotState
  working: boolean
}

const LiveWindows = memo(function LiveWindows({ onOpenChat, onShut, rowId, scene, state, working }: WindowsProps) {
  const still = useAnimationsDisabled()
  const block = useRef<HTMLDivElement>(null)
  const snap = useRef(scene.isNew)
  const [narrow, setNarrow] = useState(false)
  // A row that comes into the list with its work already running stands at its full height from its first frame.
  const [windows, setWindows] = useState<readonly LiveWindow[]>(() =>
    scene.isNew ? stepWindows([], readNow(rowId, state, 'away'), Date.now()).windows : []
  )
  const latest = useRef(windows)

  const keep = useCallback((next: readonly LiveWindow[]) => {
    if (next !== latest.current) {
      latest.current = next
      setWindows(next)
    }
  }, [])

  useLayoutEffect(() => {
    const element = block.current
    const row = element?.parentElement?.querySelector<HTMLElement>(':scope > .portal-session-row')

    if (!element || !row) {
      return
    }

    const measure = () => setNarrow(scene.measure(row))
    const sizes = new ResizeObserver(measure)
    const forget = reportHeight(element, scene.fold, scene.height)

    scene.attach(element)
    scene.onShut = ids => keep(latest.current.filter(window => !window.closing || !ids.includes(window.id)))
    measure()
    sizes.observe(row)

    return () => {
      sizes.disconnect()
      forget()
      scene.attach(null)
    }
  }, [keep, scene])

  useLayoutEffect(() => {
    scene.show(windows, snap.current, still)
    snap.current = false
  }, [narrow, scene, still, windows])

  useEffect(() => {
    let timer = 0
    let at = Infinity
    let read = -Infinity

    const wake = (when: number) => {
      const next = Math.max(when, read + TEXT_MS)

      if (next < at) {
        window.clearTimeout(timer)
        at = next
        timer = window.setTimeout(take, Math.max(0, next - performance.now()))
      }
    }

    const take = () => {
      const now = performance.now()
      const wall = Date.now()
      const { wakeAt, windows: next } = stepWindows(
        latest.current,
        readNow(rowId, state, pointerOn(block.current)),
        wall
      )

      read = now
      at = Infinity
      keep(next)
      scene.feedLines(now)

      if (next.some(window => window.state === 'working')) {
        wake(now + REST_MS)
      }

      if (wakeAt !== Infinity) {
        wake(now + wakeAt - wall)
      }
    }

    const soon = () => wake(performance.now() + SETTLE_MS)
    let agents = $subagentsBySession.get()[runtimeOf(rowId) ?? '']

    const stops = [
      onBeat(({ agentId, fuel, light, runtimeId }) => {
        if (runtimeId === runtimeOf(rowId)) {
          scene.beat(agentId ?? OWN, light, fuel)
          soon()
        }
      }),
      $subagentsBySession.listen(all => {
        const next = all[runtimeOf(rowId) ?? '']

        if (next !== agents) {
          agents = next
          soon()
        }
      }),
      $sessionSubagentSummaryById.listen(soon),
      $runtimesByRow.listen(soon),
      $todoProgressBySession.listen(soon)
    ]

    take()

    return () => {
      window.clearTimeout(timer)
      stops.forEach(stop => stop())
    }
  }, [keep, rowId, scene, state])

  const over = !windows.length && !working

  useEffect(() => {
    if (over) {
      onShut()
    }
  }, [onShut, over])

  return (
    <div className="live-windows" data-narrow={narrow ? '' : undefined} data-slot={LIVE_BLOCK} ref={block}>
      {windows.map(item => (
        <Cell item={item} key={item.id} onOpenChat={onOpenChat} rowId={rowId} scene={scene} still={still} />
      ))}
    </div>
  )
})

/** Its own component, so that a new step, which comes up to eight times a second, does not render the tip again. */
const AgentTitle = memo(function AgentTitle({ text }: { text: string }) {
  return (
    <OverflowTip hoverable={false} label={text} placement="row">
      <b>{text}</b>
    </OverflowTip>
  )
})

interface CellProps {
  item: LiveWindow
  onOpenChat: (event: MouseEvent<HTMLElement>) => void
  rowId: string
  scene: Scene
  still: boolean
}

const Cell = memo(function Cell({ item, onOpenChat, rowId, scene, still }: CellProps) {
  const { id, kind, place, progress, sessionId, state, text, title } = item

  const attach = useCallback(
    (element: HTMLElement | null) => void (element ? scene.cells.set(id, element) : scene.cells.delete(id)),
    [id, scene]
  )

  const attachLine = useCallback(
    (element: HTMLElement | null) => void (element ? scene.lines.set(id, element) : scene.lines.delete(id)),
    [id, scene]
  )

  if (kind === 'more') {
    return (
      <p className="live-cell live-more" ref={attach}>
        {text}
      </p>
    )
  }

  const step = (
    <span className="live-step">
      {place && <LiveText className="live-place" still={still} text={place} />}
      <LiveText still={still} text={text} />
    </span>
  )

  const line =
    progress === null ? (
      <i aria-hidden className="live-line" key="burn" ref={attachLine} />
    ) : (
      <i aria-hidden className="live-line" data-plan="" key="plan" style={{ transform: `scaleX(${progress})` }} />
    )

  // The chat's own step belongs to its row: a click on it is a click on the row, whose title is the button for keys.
  if (kind === 'own') {
    return (
      <div className="live-cell live-own" data-state={state} onClick={onOpenChat} ref={attach}>
        {step}
        {line}
      </div>
    )
  }

  return (
    <button
      aria-disabled={!sessionId}
      aria-label={`${title}: ${place} ${text}`}
      className="live-cell live-agent"
      data-state={state}
      onClick={() => sessionId && void openSessionInNewWindow(sessionId, { parentSessionId: rowId, watch: true })}
      // The message box keeps the focus. For the same reason, and because windows come and go, they are no tab stops:
      // the same agents stand in the chat itself for the keyboard.
      onMouseDown={event => event.preventDefault()}
      ref={attach}
      tabIndex={-1}
      type="button"
    >
      <AgentTitle text={title} />
      {step}
      {line}
    </button>
  )
})

/** The thin metal frame around a row and its windows, and the metal of the windows. */
const Frame = memo(function Frame({ scene }: { scene: Scene }) {
  const [painter] = useState(() => scene.painter())
  const attach = useCallback((element: HTMLElement | null) => scene.attachRoom(element), [scene])

  return (
    <div aria-hidden className="live-frame">
      <div ref={attach}>
        <MetalSurface handle={scene.surface} pad={0} painter={painter} />
      </div>
    </div>
  )
})

const paintAsk: Painter = ({ draw, height, width }) => {
  draw([ball(width / 2, height / 2, 5.4, { lit: 1.4 })])

  return false
}

const paintDone: Painter = ({ draw, height, width }) => {
  draw([ball(width / 2, height / 2, 3.6, { lit: 0.6 })])

  return false
}

/** Painted once. While the chat needs him the browser's compositor makes it breathe, however long that takes. */
const Drop = memo(function Drop({ asks }: { asks: boolean }) {
  return (
    <span aria-hidden className="live-drop" data-asks={asks ? '' : undefined} data-slot="live-drop">
      <span>
        <MetalSurface pad={0} painter={asks ? paintAsk : paintDone} />
      </span>
    </span>
  )
})

/** The frame of an open chat that has nothing else to show: a new one that was never sent. */
export function OpenFrame() {
  const [scene] = useState(() => new Scene())

  return metalWorks() ? <Frame scene={scene} /> : null
}

export interface LiveRowProps {
  /** How many agents of this chat are at work. */
  activeAgents: number
  /** Opens the chat, as a click on its row does. */
  onOpenChat: (event: MouseEvent<HTMLElement>) => void
  rowId: string
  selected: boolean
  state: SessionDotState
  /** Its id is in use on two machines, so live events cannot be told apart: no windows. */
  twin: boolean
}

/**
 * What a chat's row gets beside its text: windows onto the work while it works, a metal frame while it works or is the
 * open chat, and a drop while it waits for him or has finished unseen. Sits in the row's item, which is its host.
 */
export const LiveRow = memo(function LiveRow({ activeAgents, onOpenChat, rowId, selected, state, twin }: LiveRowProps) {
  // A process left running in the background is no work to watch: a server may stay up for days.
  const working = !twin && (isWorking(state) || activeAgents > 0)
  const [scene] = useState(() => new Scene())
  const [open, setOpen] = useState(working)

  useEffect(() => {
    scene.isNew = false
  }, [scene])

  if (working && !open) {
    setOpen(true)
  }

  // The click handler closes over the row and is new on every render; the windows must not render for that.
  const openChat = useRef(onOpenChat)
  openChat.current = onOpenChat
  const click = useCallback((event: MouseEvent<HTMLElement>) => openChat.current(event), [])
  const shut = useCallback(() => setOpen(false), [])

  const asks = state === 'needs-input'
  const drop = asks || (state === 'unread' && !working)
  const metal = (open || selected || drop) && metalWorks()

  return (
    <>
      {metal && (open || selected) && <Frame scene={scene} />}
      {open && (
        <LiveWindows onOpenChat={click} onShut={shut} rowId={rowId} scene={scene} state={state} working={working} />
      )}
      {metal && drop && <Drop asks={asks} />}
    </>
  )
})
