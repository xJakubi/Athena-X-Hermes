import { type Place, PLACE_NAME, placeOf, workOf } from '@/app/live-stage/places'
import { agentLine, latestSentence, type LiveTurn } from '@/app/live-stage/turn'
import { pathLeaf } from '@/lib/display-path'
import type { SubagentPopoverTask } from '@/store/session-subagent-summary'
import type { SubagentProgress, SubagentStatus } from '@/store/subagents'

/**
 * Which windows stand open under a chat, worked out from store data alone. The caller hands in what is true now and
 * the windows of a moment ago; it gets the new ones and the time to ask again.
 */

/** Where the mouse is: over the sidebar a closing window waits, and while a button is down nothing opens or closes. */
export type Pointer = 'away' | 'down' | 'over'

export interface LiveWindow {
  /** It is folding away. The caller drops it once it is shut. */
  closing: boolean
  /** When it may fold, in ms; null while it works. */
  due: null | number
  id: string
  kind: 'agent' | 'more' | 'own'
  /** Where the work happens, in a word; empty when there is no such place. */
  place: string
  /** 0..1 where the chat's own plan says how far it is, else null. */
  progress: null | number
  sessionId?: string
  state: 'done' | 'failed' | 'working'
  text: string
  title: string
}

/** One step: where, and what. */
export interface Doing {
  place: string
  text: string
}

/** What one agent is doing now. */
export interface AgentNow extends Doing {
  active: boolean
  failed: boolean
  id: string
  sessionId?: string
  startedAt: number
  title: string
}

/** What the chat's own agent is doing now; once its turn is over, how it ended. */
export interface OwnNow extends Doing {
  active: boolean
  progress: null | number
}

export interface Now {
  /** How many agents the backend counts, where it knows more than it has named. */
  activeCount: number
  agents: readonly AgentNow[]
  own: OwnNow
  pointer: Pointer
}

export const OWN = 'own'
export const MORE = 'more'
export const MAX_AGENTS = 4
/** A window that is over says so for this long before it folds. */
export const SHOWN_OVER_MS = 1400
/** The longest a closing window waits for the mouse to leave the sidebar. */
export const HOLD_MS = 4000
/** The app stands a placeholder in for an agent until its first real event. One that is replaced soon gets no window. */
const PLACEHOLDER = 'delegate-tool:'
const PLACEHOLDER_MS = 900
const POLL_MS = 200
const TEXT_MAX = 90
/** A tool that is over at once stays long enough to be read. */
const TOOL_SHOWN_S = 1.6
/** The agents' own windows stand for the tool that started them. */
const STARTS_AGENTS = 'delegate_task'

const PATH = /^(?:\S+|[a-z]:[\\/].*)$/i

/** The part of a step that says something in a narrow window: a file's name, an address without its protocol. */
export function shortStep(place: Place, detail: string): string {
  const line = detail.trim().split('\n')[0]!.trim()

  if (place === 'files' && /[\\/]/.test(line) && PATH.test(line)) {
    return pathLeaf(line)
  }

  return (place === 'web' ? line.replace(/^https?:\/\/(?:www\.)?/, '') : line).slice(0, TEXT_MAX)
}

export const plain = (text: string): Doing => ({ place: '', text })

function at(place: Place, detail: string): Doing {
  const name = PLACE_NAME[place]
  const text = shortStep(place, detail)

  return !text || text === name ? plain(name) : { place: name, text }
}

/** The newest sentence that is complete. A half one changes with every word and could never be read. */
export function finishedSentence(thought: string): string {
  const whole = /^[\s\S]*(?:[.!?](?=\s)|\n)/.exec(thought)?.[0] ?? ''

  return latestSentence(whole.replace(/[*_`#]+/g, '')).slice(0, TEXT_MAX)
}

/** The step of the chat's own agent. `now` is on the clock its events were folded in with, in seconds. */
export function ownStep(turn: LiveTurn | undefined, now: number, activeAgents: number): Doing {
  if (!turn) {
    return plain('Working')
  }

  const tools = turn.tools.filter(tool => tool.name !== STARTS_AGENTS)

  const tool =
    tools.findLast(each => each.endedAt === undefined) ?? tools.findLast(each => now - each.startedAt < TOOL_SHOWN_S)

  if (tool) {
    return at(placeOf(tool.name), tool.detail || tool.name.replaceAll('_', ' '))
  }

  if (turn.phase === 'writing') {
    return plain('Writing the answer')
  }

  if (activeAgents && turn.phase !== 'thinking') {
    return plain('Waiting for its agents')
  }

  return turn.phase === 'waiting' ? plain('Waiting for the model') : at('thinking', finishedSentence(turn.thought))
}

const OVER_TEXT: Partial<Record<SubagentStatus, string>> = {
  completed: 'Done',
  failed: 'Failed',
  interrupted: 'Stopped'
}

const oneLine = (goal: string) => goal.trim().split('\n')[0]!.trim() || 'Agent'

function agentStep(agent: SubagentProgress, now: number): Doing {
  const over = OVER_TEXT[agent.status]

  if (over || agent.status === 'queued') {
    return plain(over ?? 'Queued')
  }

  if (!agent.stream.length) {
    return plain('Starting')
  }

  const { detail, place } = workOf(agent, now, agentLine)

  return at(place, detail)
}

export const agentNow = (agent: SubagentProgress, now: number): AgentNow => ({
  ...agentStep(agent, now),
  active: OVER_TEXT[agent.status] === undefined,
  failed: agent.status === 'failed',
  id: agent.id,
  sessionId: agent.sessionId,
  startedAt: agent.startedAt,
  title: oneLine(agent.goal)
})

/** An agent this window has heard no events of: the backend's roster names it, but not its step. */
export const taskNow = (task: SubagentPopoverTask): AgentNow => ({
  ...plain(OVER_TEXT[task.status] ?? (task.status === 'queued' ? 'Queued' : 'Working')),
  active: OVER_TEXT[task.status] === undefined,
  failed: task.status === 'failed',
  id: task.id,
  startedAt: task.startedAt,
  title: oneLine(task.goal)
})

/** "3/7" of the chat's plan as a share. */
export function planShare(progress: string | undefined): null | number {
  const [done, all] = (progress ?? '').split('/').map(Number)

  return all ? (done ?? 0) / all : null
}

const same = (a: LiveWindow, b: LiveWindow) => (Object.keys(b) as (keyof LiveWindow)[]).every(key => a[key] === b[key])

const fresh = (window: Partial<LiveWindow> & Pick<LiveWindow, 'id' | 'kind' | 'text'>): LiveWindow => ({
  closing: false,
  due: null,
  place: '',
  progress: null,
  sessionId: undefined,
  state: 'working',
  title: '',
  ...window
})

const fromAgent = ({ id, place, sessionId, text, title }: AgentNow) =>
  fresh({ id, kind: 'agent', place, sessionId, text, title })

const fromOwn = ({ place, progress, text }: OwnNow) => fresh({ id: OWN, kind: 'own', place, progress, text })

export interface Step {
  /** Ask again at this time, in ms, even if nothing happens; Infinity when there is no need. */
  wakeAt: number
  windows: readonly LiveWindow[]
}

/** The windows that stand now, given those that stood a moment ago. Keeps the old array when nothing changed. */
export function stepWindows(
  previous: readonly LiveWindow[],
  { activeCount, agents, own, pointer }: Now,
  now: number
): Step {
  let wakeAt = Infinity
  const wake = (at: number) => {
    wakeAt = Math.min(wakeAt, at)
  }

  /** A window whose work is over: it waits for its time, then for the mouse, then folds. */
  const over = (window: LiveWindow, due: number): LiveWindow => {
    const held = pointer === 'down' || (pointer === 'over' && now < due + HOLD_MS)

    if (now >= due && !held) {
      return { ...window, closing: true, due }
    }

    wake(now < due ? due : now + POLL_MS)

    return { ...window, due }
  }

  const byId = new Map(agents.map(agent => [agent.id, agent]))
  const next: LiveWindow[] = []

  for (const window of previous) {
    if (window.kind === 'own') {
      const { place, text } = own

      next.push(
        own.active
          ? fromOwn(own)
          : window.closing
            ? window
            : over({ ...window, place, state: 'done', text }, window.due ?? now + SHOWN_OVER_MS)
      )
    } else if (window.kind === 'agent') {
      const agent = byId.get(window.id)

      if (agent?.active) {
        next.push(fromAgent(agent))
      } else if (window.closing) {
        next.push(window)
      } else if (agent) {
        const { failed, place, text } = agent
        const state = failed ? 'failed' : 'done'
        next.push(over({ ...window, place, state, text }, window.due ?? now + SHOWN_OVER_MS))
      } else {
        next.push(over(window, window.due ?? now))
      }
    }
  }

  const open = new Set(next.map(window => window.id))
  const waiting = agents
    .filter(agent => agent.active && !open.has(agent.id))
    .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))

  // Under a pressed button nothing moves: it may be the start of a drag, and a click must land where it began.
  if (pointer === 'down') {
    wake(now + POLL_MS)
  } else {
    if (own.active && !open.has(OWN)) {
      next.unshift(fromOwn(own))
    }

    let free = MAX_AGENTS - next.filter(window => window.kind === 'agent' && !window.closing).length

    for (const agent of [...waiting]) {
      const ripe = agent.id.startsWith(PLACEHOLDER) ? agent.startedAt + PLACEHOLDER_MS : 0

      if (now < ripe) {
        waiting.splice(waiting.indexOf(agent), 1)
        wake(ripe)
      } else if (free > 0) {
        waiting.splice(waiting.indexOf(agent), 1)
        next.push(fromAgent(agent))
        free -= 1
      }
    }
  }

  const named = agents.filter(agent => agent.active).length
  const hidden = waiting.length + Math.max(0, activeCount - named)
  const more = previous.find(window => window.kind === 'more')

  if (hidden && (more || pointer !== 'down')) {
    const alone = !next.some(window => window.kind === 'agent')
    const text = alone ? `${hidden} agent${hidden === 1 ? '' : 's'} at work` : `and ${hidden} more`
    next.push(fresh({ id: MORE, kind: 'more', text }))
  } else if (more) {
    next.push(more.closing ? more : over(more, more.due ?? now))
  }

  const before = new Map(previous.map(window => [window.id, window]))

  const windows = next.map(window => {
    const old = before.get(window.id)

    return old && same(old, window) ? old : window
  })

  const unchanged = windows.length === previous.length && windows.every((window, index) => window === previous[index])

  return { wakeAt, windows: unchanged ? previous : windows }
}
