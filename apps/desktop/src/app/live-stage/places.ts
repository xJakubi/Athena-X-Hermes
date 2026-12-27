import type { SubagentProgress, SubagentWork } from '@/store/subagents'

/** Where work happens. A drop flies to the place of what its subagent is doing. */
export type Place = 'files' | 'other' | 'terminal' | 'thinking' | 'web'

export const PLACE_NAME: Record<Place, string> = {
  files: 'Files',
  other: 'Tools',
  terminal: 'Terminal',
  thinking: 'Thinking',
  web: 'Web'
}

/** Left to right, always the same, so a place can be found without looking for it. */
export const PLACE_ORDER: readonly Place[] = ['thinking', 'files', 'terminal', 'web', 'other']

const FILES = /file|patch|notebook|^(read|write|edit|grep|glob|ls|view|create)\b/
const TERMINAL = /terminal|shell|bash|execute|process|command|powershell/
const WEB = /web|browser|fetch|url|http|search/

export function placeOf(tool: string): Place {
  const name = tool.toLowerCase()

  return FILES.test(name) ? 'files' : TERMINAL.test(name) ? 'terminal' : WEB.test(name) ? 'web' : 'other'
}

export interface Work {
  /** The file, command or address itself. */
  detail: string
  /** A file that can be looked into, and what is being written there. */
  file: null | SubagentWork
  id: string
  place: Place
  title: string
  /** When it last did something, in ms: the newest are shown open when there is no room for all. */
  touched: number
}

/** A subagent that only thinks for this long after a tool has left the tool's place. */
const LINGER_MS = 6000

const PREVIEW = /^[^(]*\("([\s\S]*)"\)$/

/** Files whose lines never go on screen, however much a subagent works on them. */
const PRIVATE = /(^|[\\/])\.env|secret|credential|token|password|\.(pem|key|pfx|p12)$/i

export const mayPeek = (file: null | SubagentWork) =>
  file !== null && /\.[a-z0-9]{1,8}$/i.test(file.path) && !PRIVATE.test(file.path)

export function workOf(agent: SubagentProgress, now: number, line: (text: string) => string): Work {
  const last = agent.stream.at(-1)
  const tool = agent.stream.findLast(entry => entry.kind === 'tool')
  const thinking = !tool || (last !== tool && now - tool.at > LINGER_MS)
  const base = { id: agent.id, title: agent.goal, touched: agent.updatedAt }

  if (thinking || !tool) {
    const text = last ? line(last.text) : agent.status === 'queued' ? 'Queued' : 'Starting'

    return { ...base, detail: text, file: null, place: 'thinking' }
  }

  const detail = PREVIEW.exec(tool.text)?.[1] ?? tool.text
  const place = agent.currentTool ? placeOf(agent.currentTool) : placeOf(tool.text.split('(')[0]!)

  return { ...base, detail, file: place === 'files' ? (agent.work ?? null) : null, place }
}
