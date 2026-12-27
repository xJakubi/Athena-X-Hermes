import './live-stage.css'

import { useStore } from '@nanostores/react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'
import { useSessionView } from '@/app/chat/session-view'
import { CipherWall } from '@/app/mercury/cipher-wall'
import { Finish } from '@/app/mercury/finish'
import { CORNER } from '@/app/metal/shapes'
import { toolPresentVerb } from '@/components/assistant-ui/tool/run-summary'
import { onGatewayEvent } from '@/contrib/events'
import { persistentAtom } from '@/lib/persisted'
import { useSessionSlice } from '@/lib/use-session-slice'
import { sessionAwaitingInput } from '@/store/prompts'
import { $subagentsBySession, activeSubagentCount, type SubagentProgress } from '@/store/subagents'
import { openSessionInNewWindow } from '@/store/windows'

import { Decoded } from './decoded'
import { type Column, createMetal, type Fate, MAX_DROPS, type Metal, settle, snapMetal, stepMetal } from './metal'
import { createMetalRenderer } from './metal-renderer'
import { Peek } from './peek'
import { mayPeek, PLACE_NAME, placeOf, type Work, workOf } from './places'
import {
  agentLine,
  applyLiveEvent,
  createLiveTurn,
  latestSentence,
  type LivePhase,
  type LiveSnapshot,
  type LiveTool,
  snapshotTurn
} from './turn'

type StageSize = 'full' | 'slim' | 'stage'

const $stageSize = persistentAtom<StageSize>('hermes.desktop.liveStage.v1', 'stage', {
  decode: raw => (raw === 'slim' || raw === 'full' ? raw : 'stage'),
  encode: value => value
})

const PHASE_LABEL: Record<LivePhase, string> = {
  thinking: 'Thinking',
  waiting: 'Waiting for the model',
  working: 'Working',
  writing: 'Writing'
}

/** How often the text around the metal catches up with the stream. */
const TEXT_INTERVAL_MS = 120
/** A tool that is over at once stays out long enough to be read. */
const TOOL_SHOWN_S = 1.6
/** The subagents themselves stand for the tool that started them. */
const STARTS_AGENTS = new Set(['delegate_task'])
/** How far the metal's ground reaches past the box, in CSS pixels. */
const APRON = 8
const HEADER_PX = 46

const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`
const seconds = () => performance.now() / 1000

function clock(total: number): string {
  const whole = Math.max(0, Math.floor(total))
  const pad = (value: number) => String(value).padStart(2, '0')

  return whole < 3600
    ? `${Math.floor(whole / 60)}:${pad(whole % 60)}`
    : `${Math.floor(whole / 3600)}:${pad(Math.floor((whole % 3600) / 60))}:${pad(whole % 60)}`
}

/** One thing going on: a subagent, or a tool the agent itself is running. */
interface Item extends Work {
  agent?: SubagentProgress
  failed: boolean
  fate: Fate
  meta: string
}

function agentItem(agent: SubagentProgress, wall: number): Item {
  const failed = agent.status === 'failed' || agent.status === 'interrupted'
  const working = agent.status === 'queued' || agent.status === 'running'

  return {
    ...workOf(agent, wall, agentLine),
    agent,
    failed: agent.stream.at(-1)?.isError === true,
    fate: working ? 'working' : failed ? 'failed' : 'done',
    meta: [clock((wall - agent.startedAt) / 1000), agent.toolCount ? counted(agent.toolCount, 'tool') : '']
      .filter(Boolean)
      .join(' · ')
  }
}

function toolItem(tool: LiveTool, now: number): Item {
  const place = placeOf(tool.name)
  const until = tool.endedAt === undefined ? Infinity : Math.max(tool.endedAt, tool.startedAt + TOOL_SHOWN_S)

  return {
    detail: tool.detail || tool.name,
    failed: tool.failed,
    fate: now < until ? 'working' : tool.failed ? 'failed' : 'done',
    file: place === 'files' ? tool.file : null,
    id: `tool:${tool.id}`,
    meta: `${((tool.endedAt ?? now) - tool.startedAt).toFixed(1)}s`,
    place,
    title: toolPresentVerb(tool.name),
    touched: tool.startedAt * 1000
  }
}

interface SceneRefs {
  ground: RefObject<HTMLDivElement | null>
  lenses: RefObject<Map<string, HTMLElement>>
  stage: RefObject<HTMLDivElement | null>
}

/** Owns every per-frame write: the metal and where the windows sit. React never renders here. */
function useScene({ ground, lenses, stage }: SceneRefs, metal: Metal, still: boolean) {
  useEffect(() => {
    const back = ground.current
    const root = stage.current
    const dock = root?.closest<HTMLElement>('[data-slot="composer-dock"]')
    const frame = root?.parentElement
    const input = dock?.querySelector<HTMLElement>('[data-slot="composer-surface"]')

    if (!back || !root || !dock || !frame || !input) {
      return
    }

    // A canvas that gave up its context cannot be drawn on again, so every run of this brings its own.
    const surface = document.createElement('canvas')
    const renderer = createMetalRenderer(surface)
    back.replaceChildren(surface)
    let handle = 0
    let last = seconds()
    let size = ''

    root.toggleAttribute('data-flat', renderer === null)
    // The box is drawn as metal from now on, so its own ground and edge step aside.
    dock.toggleAttribute('data-metal', renderer !== null)

    /** The ground runs from the stage's top to just under the box, whatever stands between the two. */
    const place = () => {
      const outer = dock.getBoundingClientRect()
      const box = input.getBoundingClientRect()
      const shown = frame.getBoundingClientRect()
      const gap = Number.parseFloat(getComputedStyle(root).marginBottom) || 0
      const width = box.width + APRON * 2
      const height = box.bottom + APRON - (shown.bottom - gap - root.offsetHeight)
      const ratio = window.devicePixelRatio || 1
      const next = `${width.toFixed(1)}x${height.toFixed(1)}@${ratio}`

      if (next !== size && height > 0) {
        size = next
        Object.assign(back.style, {
          bottom: `${outer.bottom - box.bottom - APRON}px`,
          height: `${height}px`,
          left: `${box.left - outer.left - APRON}px`,
          width: `${width}px`
        })
        renderer?.resize(width, height, ratio)
      }

      metal.width = width
      metal.height = height
      metal.top = root.offsetHeight > 80 ? HEADER_PX : 0
      const row = root.querySelector('.live-beads')?.getBoundingClientRect()
      metal.row = row
        ? {
            width: row.width,
            x: row.left - box.left + APRON,
            y: row.top + row.height / 2 - (box.bottom + APRON - height)
          }
        : null
      // A bar standing on the box (its list of subagents) counts as the box, or drops would come out behind it.
      const between = box.top - shown.bottom
      const tall = between > gap ? box.height + between : box.height
      metal.box.hw = box.width / 2
      metal.box.hh = tall / 2
      metal.box.x = width / 2
      metal.box.y = height - APRON - tall / 2
      // While the stage folds open or shut, so does the ground.
      back.style.clipPath = `inset(${Math.max(0, height - (box.bottom + APRON - shown.top)).toFixed(1)}px 0 0 round ${CORNER}px)`
    }

    const paint = () => {
      const now = seconds()

      stepMetal(metal, now - last)
      last = now

      if (still) {
        snapMetal(metal)
      }

      renderer?.draw(metal, 0.85)

      for (const drop of metal.drops) {
        const lens = lenses.current.get(drop.id)

        if (lens) {
          lens.style.width = `${(drop.hw * 2).toFixed(1)}px`
          lens.style.height = `${(drop.hh * 2).toFixed(1)}px`
          lens.style.transform = `translate3d(${(drop.x - drop.hw).toFixed(1)}px, ${(drop.y - drop.hh).toFixed(1)}px, 0)`
          lens.style.setProperty('--open', drop.opened.toFixed(2))
        }
      }
    }

    // Known before the first drop leaves, so it leaves from the right spot.
    place()

    // Measured again only when something changes its size. That is told after the page is laid out and before it is
    // shown, so the metal is never a frame behind what it surrounds.
    const sizes = new ResizeObserver(() => {
      place()
      renderer?.draw(metal, 0.85)
    })

    for (const element of [dock, frame, input, root]) {
      sizes.observe(element)
    }

    // Reduced motion: a still picture now and then, no loop.
    if (still) {
      paint()
      handle = window.setInterval(paint, 1000)
    } else {
      const loop = () => {
        paint()
        handle = requestAnimationFrame(loop)
      }

      handle = requestAnimationFrame(loop)
    }

    return () => {
      if (still) {
        window.clearInterval(handle)
      } else {
        cancelAnimationFrame(handle)
      }

      sizes.disconnect()
      dock.removeAttribute('data-metal')
      renderer?.dispose()
    }
  }, [ground, lenses, metal, stage, still])
}

interface LensProps {
  cwd: null | string
  item: Item
  lenses: RefObject<Map<string, HTMLElement>>
  parentSessionId: null | string
  still: boolean
  tall: boolean
}

/** What is written in a drop. Clicking a subagent's opens its own chat. */
function Lens({ cwd, item, lenses, parentSessionId, still, tall }: LensProps) {
  const sessionId = item.agent?.sessionId

  return (
    <button
      aria-label={`${item.title}: ${item.detail}`}
      className="live-lens"
      data-failed={item.failed ? '' : undefined}
      data-place={item.place}
      data-tall={tall ? '' : undefined}
      data-tool={item.agent ? undefined : ''}
      disabled={!sessionId}
      onClick={() => sessionId && void openSessionInNewWindow(sessionId, { parentSessionId, watch: true })}
      ref={element => {
        if (element) {
          lenses.current.set(item.id, element)
        } else {
          lenses.current.delete(item.id)
        }
      }}
      type="button"
    >
      <span className="live-lens-title">
        <span>{item.title}</span>
        <span>{item.meta}</span>
      </span>
      <Decoded className="live-lens-detail" still={still} text={item.detail} />
      {tall && item.file && mayPeek(item.file) && (
        <Peek cwd={cwd} file={item.file} key={`${item.file.path}:${item.file.line}:${item.file.text.length}`} />
      )}
    </button>
  )
}

interface StageProps {
  agents: readonly SubagentProgress[]
  awaitingInput: boolean
  busy: boolean
  cwd: null | string
  sessionId: null | string
  startedAt: null | number
  storedSessionId: null | string
}

interface Shown extends LiveSnapshot {
  columns: readonly Column[]
  items: readonly Item[]
  tall: ReadonlySet<string>
  wall: number
}

const NOTHING: ReadonlySet<string> = new Set()

function Stage({ agents, awaitingInput, busy, cwd, sessionId, startedAt, storedSessionId }: StageProps) {
  const size = useStore($stageSize)
  const still = useAnimationsDisabled()
  // Leaving, it keeps its last props: whatever still ran then is over now, and falls back in before the stage folds.
  const present = useIsPresent()
  const [metal] = useState(createMetal)
  const [turn] = useState(createLiveTurn)
  const [shown, setShown] = useState<Shown>(() => ({
    ...snapshotTurn(turn),
    columns: [],
    items: [],
    tall: NOTHING,
    wall: Date.now()
  }))
  const ground = useRef<HTMLDivElement | null>(null)
  const stage = useRef<HTMLDivElement | null>(null)
  const lenses = useRef(new Map<string, HTMLElement>())

  useScene({ ground, lenses, stage }, metal, still)

  useEffect(
    () =>
      onGatewayEvent('*', event => {
        if (sessionId && event.session_id === sessionId && !event.replayed) {
          applyLiveEvent(turn, metal, event, seconds())
        }
      }),
    [metal, sessionId, turn]
  )

  useEffect(() => {
    const read = () => {
      const now = seconds()
      const wall = Date.now()
      const snapshot = snapshotTurn(turn)

      const all = [
        ...snapshot.tools.filter(tool => !STARTS_AGENTS.has(tool.name)).map(tool => toolItem(tool, now)),
        ...agents.map(agent => agentItem(agent, wall))
      ]

      const items = present ? all : []

      const over = agents.filter(agent => agent.status !== 'queued' && agent.status !== 'running').length

      metal.lineTarget = agents.length ? over / agents.length : 0
      metal.emberTarget = snapshot.tools.some(tool => tool.failed && now - (tool.endedAt ?? 0) < 1.5) ? 1 : 0
      settle(
        metal,
        items.map(item => ({ ...item, tall: mayPeek(item.file) }))
      )
      setShown({
        ...snapshot,
        columns: metal.columns,
        items: items.filter(item => item.fate === 'working').slice(0, MAX_DROPS),
        tall: new Set(metal.drops.filter(drop => drop.home.open && drop.home.hh > 40).map(drop => drop.id)),
        wall
      })
    }

    read()
    const id = window.setInterval(read, TEXT_INTERVAL_MS)

    return () => window.clearInterval(id)
  }, [agents, awaitingInput, busy, metal, present, turn])

  const running = agents.filter(agent => agent.status === 'queued' || agent.status === 'running').length
  const over = agents.length - running
  const began = startedAt ?? agents[0]?.startedAt ?? shown.wall
  const crowd = shown.columns.length > 0

  const status = awaitingInput
    ? 'Waiting for you'
    : !busy && running
      ? `${counted(running, 'agent')} still working`
      : PHASE_LABEL[shown.phase]

  return (
    <>
      <div aria-hidden className="live-ground" ref={ground} />
      <div
        className="live-stage"
        data-crowd={crowd ? '' : undefined}
        data-phase={awaitingInput ? 'waiting' : shown.phase}
        data-size={size}
        ref={stage}
      >
        <header>
          <span className="live-status" role="status">
            <Decoded still={still} text={status} />
          </span>
          <time>{clock((shown.wall - began) / 1000)}</time>
          <span className="live-now">{(crowd || size === 'slim') && latestSentence(shown.thought)}</span>
          {size === 'slim' && (
            <span
              aria-hidden
              className="live-beads"
              style={{ '--beads': Math.min(20, Math.max(running, shown.items.length)) } as CSSProperties}
            />
          )}
          <span className="live-counts">
            {[
              agents.length > 1 && `${over} of ${agents.length} agents done`,
              shown.toolsDone > 0 && `${counted(shown.toolsDone, 'tool')} done`
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <button
            aria-label={size === 'slim' ? 'Open live view' : 'Shrink live view'}
            onClick={() => $stageSize.set(size === 'slim' ? 'stage' : 'slim')}
            type="button"
          >
            <svg aria-hidden viewBox="0 0 16 16">
              <path d={size === 'slim' ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} />
            </svg>
          </button>
          {size !== 'slim' && (
            <button
              aria-label={size === 'full' ? 'Dock live view' : 'Expand live view'}
              onClick={() => $stageSize.set(size === 'full' ? 'stage' : 'full')}
              type="button"
            >
              <svg aria-hidden viewBox="0 0 16 16">
                <path d={size === 'full' ? 'M7 3v4H3M9 13V9h4' : 'M9 3h4v4M7 13H3V9'} />
              </svg>
            </button>
          )}
        </header>
        {!crowd && size !== 'slim' && <CipherWall active={present} thought={shown.thought} />}
        {size !== 'slim' && (
          <div aria-hidden className="live-places">
            {shown.columns.map(({ count, place, width, x, y }) => (
              <span key={place} style={{ '--width': `${width}px`, '--x': `${x}px`, '--y': `${y}px` } as CSSProperties}>
                {PLACE_NAME[place]}
                {count > 1 && <em>{count}</em>}
              </span>
            ))}
          </div>
        )}
        <div className="live-lenses">
          {shown.items.map(item => (
            <Lens
              cwd={cwd}
              item={item}
              key={item.id}
              lenses={lenses}
              parentSessionId={storedSessionId ?? sessionId}
              still={still}
              tall={shown.tall.has(item.id)}
            />
          ))}
        </div>
      </div>
    </>
  )
}

/**
 * The waiting view: the message box itself, as liquid metal. It heaves while the agent thinks, and every tool and
 * subagent is a drop of it that flies to its work, shows it, and falls back in. The real box stays where it is, ready
 * for the next message. Every movement is a gateway event; when the session goes quiet, so does the metal.
 */
export function LiveStage({ cwd, sessionId }: { cwd: null | string; sessionId: null | string }) {
  const view = useSessionView()
  const busy = useStore(view.$busy)
  const startedAt = useStore(view.$turnStartedAt)
  const storedSessionId = useStore(view.$storedId)
  const awaitingInput = useStore(useMemo(() => sessionAwaitingInput(sessionId), [sessionId]))
  const agents = useSessionSlice($subagentsBySession, sessionId)
  const live = busy || activeSubagentCount(agents) > 0

  return (
    <>
      <AnimatePresence initial={false}>
        {live && (
          <motion.div
            // Height only: a faded frame would lift the metal's ground above the box it has to stay under.
            animate={{ height: 'auto' }}
            className="live-stage-frame"
            // Held a beat so the last drop is seen falling back in before the stage folds.
            exit={{ height: 0, transition: { damping: 34, delay: 0.9, stiffness: 260, type: 'spring' } }}
            initial={{ height: 0 }}
            key="live"
            transition={{ damping: 30, stiffness: 240, type: 'spring' }}
          >
            <Stage
              agents={agents}
              awaitingInput={awaitingInput}
              busy={busy}
              cwd={cwd}
              sessionId={sessionId}
              startedAt={startedAt}
              storedSessionId={storedSessionId}
            />
          </motion.div>
        )}
      </AnimatePresence>
      <Finish
        agents={{
          countSince: since => agents.filter(agent => agent.startedAt >= since).length,
          working: () => activeSubagentCount(agents) > 0
        }}
        sessionId={sessionId}
      />
    </>
  )
}
