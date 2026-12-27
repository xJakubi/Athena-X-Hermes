import type { SubagentWork } from '@/store/subagents'

import { type Metal, pulse } from './metal'

/**
 * What one turn is doing right now, folded from raw gateway events.
 *
 * Mutable on purpose: tokens arrive far faster than React should render. The canvas reads this object
 * every frame; the text around it reads `snapshotTurn`, taken a few times a second.
 */

export type LivePhase = 'thinking' | 'waiting' | 'working' | 'writing'

export interface LiveTool {
  detail: string
  endedAt?: number
  failed: boolean
  file: null | SubagentWork
  id: string
  name: string
  startedAt: number
}

export interface LiveTurn {
  phase: LivePhase
  thought: string
  /** Something else happened since the last piece of the thought, so the next one starts a new paragraph. */
  thoughtBroken: boolean
  tools: LiveTool[]
  toolsDone: number
}

export interface LiveSnapshot {
  phase: LivePhase
  thought: string
  tools: readonly LiveTool[]
  toolsDone: number
}

const THOUGHT_MAX = 2400
const TOOLS_KEPT = 24
const DETAIL_MAX = 160

export const createLiveTurn = (): LiveTurn => ({
  phase: 'waiting',
  thought: '',
  thoughtBroken: false,
  tools: [],
  toolsDone: 0
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, DETAIL_MAX)

function toolDetail(payload: Record<string, unknown>): string {
  const named = text(payload.context) || text(payload.preview)

  if (named) {
    return oneLine(named)
  }

  return isRecord(payload.args) ? oneLine(Object.values(payload.args).map(text).find(Boolean) ?? '') : ''
}

/** The file a tool is on, as the subagents' events name theirs. */
function toolFile({ args }: Record<string, unknown>): null | SubagentWork {
  return isRecord(args) && text(args.path)
    ? {
        line: typeof args.offset === 'number' ? args.offset : 1,
        path: text(args.path),
        text: (text(args.new_string) || text(args.content)).slice(0, 1200)
      }
    : null
}

const toolFailed = (result: unknown): boolean => isRecord(result) && (Boolean(result.error) || result.success === false)

/** Fold one event of this session in. `at` is in seconds, on the clock the canvas draws with. */
export function applyLiveEvent(
  turn: LiveTurn,
  metal: Metal,
  event: { payload?: unknown; type: string },
  at: number
): void {
  const payload = isRecord(event.payload) ? event.payload : {}
  const chunk = text(payload.text)

  switch (event.type) {
    case 'message.start':
      Object.assign(turn, createLiveTurn())

      return

    // The CLI's spinner words, not the model's reasoning: movement, never text.
    case 'thinking.delta':
      turn.phase = 'thinking'
      pulse(metal, null, 0.05)

      return

    case 'reasoning.delta':
      if (chunk) {
        // Not told from the phase: the spinner sets that to thinking before the new thought arrives.
        const gap = turn.thoughtBroken && turn.thought ? '\n' : ''
        turn.phase = 'thinking'
        turn.thoughtBroken = false
        turn.thought = (turn.thought + gap + chunk).slice(-THOUGHT_MAX)
        pulse(metal, null, Math.min(0.16, 0.04 + chunk.length / 260))
      }

      return

    case 'message.delta':
      if (chunk) {
        turn.phase = 'writing'
        turn.thoughtBroken = true
        pulse(metal, null, Math.min(0.12, 0.03 + chunk.length / 320))
      }

      return

    case 'tool.generating':
      turn.phase = 'working'
      pulse(metal, null, 0.2)

      return

    case 'tool.start':
      turn.phase = 'working'
      turn.thoughtBroken = true
      turn.tools = [
        ...turn.tools.filter(tool => tool.id !== text(payload.tool_id)),
        {
          detail: toolDetail(payload),
          failed: false,
          file: toolFile(payload),
          id: text(payload.tool_id),
          name: text(payload.name),
          startedAt: at
        }
      ].slice(-TOOLS_KEPT)
      pulse(metal, null, 0.55)

      return

    case 'tool.complete': {
      const failed = toolFailed(payload.result)

      turn.toolsDone += 1
      turn.tools = turn.tools.map(tool => (tool.id === text(payload.tool_id) ? { ...tool, endedAt: at, failed } : tool))
      turn.phase = turn.tools.some(tool => tool.endedAt === undefined) ? 'working' : 'waiting'
      pulse(metal, null, 0.4)

      return
    }

    case 'message.complete':
      turn.phase = 'waiting'
      turn.tools = turn.tools.map(tool => (tool.endedAt === undefined ? { ...tool, endedAt: at } : tool))

      return

    case 'subagent.thinking':
    case 'subagent.progress':
      pulse(metal, text(payload.subagent_id), 0.22)

      return

    case 'subagent.tool':
      pulse(metal, text(payload.subagent_id), 0.9)
  }
}

/** The CLI's spinner: a face, then one verb and dots. Subagents relay it as their "thinking". A face has no
 *  Latin word in it, whatever else it is drawn with. */
function isSpinner(line: string): boolean {
  const [, face] = /^(.+?)\s+\p{L}+(?:\.{3}|…)$/u.exec(line.trim()) ?? []

  return face !== undefined && !/\p{Script=Latin}{2}/u.test(face)
}

/** What a subagent's latest line says to a reader. */
export const agentLine = (line: string): string => (isSpinner(line) ? 'Thinking' : line)

/** The newest sentence of a thought from its start, for the one-line view. */
export function latestSentence(thought: string): string {
  const sentences = thought.trim().split(/(?<=[.!?])\s+|\n+/)

  return sentences.at(-1) ?? ''
}

export const snapshotTurn = ({ phase, thought, tools, toolsDone }: LiveTurn): LiveSnapshot => ({
  phase,
  thought,
  tools,
  toolsDone
})
