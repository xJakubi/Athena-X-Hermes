import type { MoveName } from './performer'
import type { Tone } from './tone'
import type { Occasion } from './words'

/**
 * What he makes of what happens. Pure: events and the clock go in, moves come out. Every reaction has a real
 * cause and is as big as its cause, and while the user types or reads he keeps still. Times are in seconds.
 */

export interface Reaction {
  acts: readonly MoveName[]
  say?: Occasion
  /** How long the thing took, for lines that mention it. */
  seconds?: number
}

interface Turn {
  doing: MoveName
  fails: number
  startedAt: number
  tools: number
  touchedAt: number
}

export interface Mind {
  asking: boolean
  /** Subagents at work, in every chat. */
  crew: number
  idleAt: number
  inputAt: number
  lateAt: number
  /** Something finished while the user was away. */
  missed: boolean
  painting: boolean
  repliedAt: number
  scrolledAt: number
  turns: Map<string, Turn>
  typedAt: number
}

/** With no key, click or pointer for this long, the user has left. */
export const AWAY_AFTER = 240
const LONG_AFTER = 150
const SIT_AFTER = 70
const LATE_EVERY = 45 * 60
const NEVER = Number.NEGATIVE_INFINITY

export const createMind = (now: number): Mind => ({
  asking: false,
  crew: 0,
  idleAt: now + 40,
  inputAt: now,
  lateAt: NEVER,
  missed: false,
  painting: false,
  repliedAt: NEVER,
  scrolledAt: NEVER,
  turns: new Map(),
  typedAt: NEVER
})

/** First match wins. Names of plugin and MCP tools vary, so this goes by the words in them. */
const TOOLS: readonly (readonly [RegExp, MoveName])[] = [
  [/image|paint|draw/, 'paint'],
  [/delegate|subagent|spawn/, 'conduct'],
  [/search|browser|web|find|grep|maps|fetch/, 'search'],
  [/write|patch|edit|create|todo|note|memory|manage/, 'type'],
  [/read|view|vision|list|describe|history|status|get/, 'read'],
  [/terminal|execute|process|run|bash|shell|code/, 'build']
]

export const toolMove = (name: string): MoveName =>
  TOOLS.find(([pattern]) => pattern.test(name.toLowerCase()))?.[1] ?? 'build'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const failed = (result: unknown) => isRecord(result) && (Boolean(result.error) || result.success === false)

function finish(mind: Mind, id: string, status: unknown, now: number): null | Reaction {
  const turn = mind.turns.get(id)

  if (!turn) {
    return null
  }

  const seconds = now - turn.startedAt
  mind.turns.delete(id)
  mind.repliedAt = now
  mind.idleAt = Math.max(mind.idleAt, now + 45)

  if (status === 'interrupted') {
    return { acts: ['poked'] }
  }

  mind.missed ||= now - mind.inputAt > AWAY_AFTER

  if (status === 'error') {
    return { acts: ['fail'], say: 'fail' }
  }

  if (seconds >= LONG_AFTER || turn.tools >= 15) {
    return { acts: ['flip'], say: 'long', seconds }
  }

  return { acts: seconds < 12 && turn.tools < 2 ? ['nod'] : ['deliver'] }
}

/** One gateway event, from any chat. */
export function hear(
  mind: Mind,
  event: { payload?: unknown; replayed?: unknown; session_id?: null | string; type: string },
  now: number
): null | Reaction {
  const id = event.session_id

  if (!id || event.replayed) {
    return null
  }

  const payload = isRecord(event.payload) ? event.payload : {}

  const doing = (move: MoveName) => {
    const turn = mind.turns.get(id) ?? { doing: move, fails: 0, startedAt: now, tools: 0, touchedAt: now }
    mind.turns.set(id, Object.assign(turn, { doing: move, touchedAt: now }))

    return turn
  }

  switch (event.type) {
    case 'message.start':
      mind.turns.delete(id)
      doing('think')

      return null

    case 'thinking.delta':
    case 'reasoning.delta':
      // Between two tools he keeps the tool in hand rather than dropping it for a moment.
      if (now - (mind.turns.get(id)?.touchedAt ?? NEVER) > 1.5 || !mind.turns.get(id)?.tools) {
        doing('think')
      }

      return null

    case 'message.delta':
      doing('type')

      return null

    case 'tool.start':
      doing(toolMove(typeof payload.name === 'string' ? payload.name : '')).tools += 1

      return null

    case 'tool.complete': {
      const turn = mind.turns.get(id)

      if (!turn) {
        return null
      }

      turn.touchedAt = now
      turn.fails = failed(payload.result) ? turn.fails + 1 : 0

      // One failed try is part of the work. Three in a row is a bad day.
      return turn.fails === 3 ? { acts: ['fail'] } : null
    }

    case 'message.complete':
      return payload.paused ? null : finish(mind, id, payload.status, now)

    case 'error':
      return finish(mind, id, 'error', now)

    default:
      return null
  }
}

/** The user sent something. `cheeky` lets him sulk before he says sorry. */
export function answer(tone: Tone, cheeky: boolean): Reaction {
  switch (tone) {
    case 'big':
      return { acts: ['resolve'], say: 'big' }

    case 'cheer':
      return { acts: ['happy'] }

    case 'hurry':
      return { acts: ['resolve'], say: 'hurry' }

    case 'mad':
      return { acts: cheeky ? ['mad', 'sorry', 'resolve'] : ['sorry', 'resolve'], say: 'mad' }

    case 'thanks':
      return { acts: ['love'], say: 'thanks' }

    case 'weary':
      return { acts: ['tired', 'coffee'], say: 'weary' }

    default:
      return { acts: ['nod'] }
  }
}

export type Sign = 'move' | 'scroll' | 'type'

/** The user did something. After an absence he is greeted, with whatever was finished meanwhile. */
export function notice(mind: Mind, sign: Sign, now: number): null | Reaction {
  const away = now - mind.inputAt
  mind.inputAt = now

  if (sign === 'type') {
    mind.typedAt = now
  } else if (sign === 'scroll') {
    mind.scrolledAt = now
  }

  if (away < AWAY_AFTER) {
    return null
  }

  const { missed } = mind
  mind.missed = false

  if (isWorking(mind)) {
    return { acts: ['wave'] }
  }

  return { acts: missed ? ['wake', 'deliver'] : ['wake', 'wave'], say: 'back' }
}

export const isWorking = (mind: Mind): boolean => mind.turns.size > 0 || mind.crew > 0 || mind.painting || mind.asking

/** Typing, reading, or a reply just came: no time for tricks. */
export const isQuietTime = (mind: Mind, now: number): boolean =>
  now - mind.typedAt < 8 || now - mind.scrolledAt < 15 || now - mind.repliedAt < 20

/** What he does as long as nothing new happens. `shown` is the chat on screen, which goes before the others. */
export function steady(mind: Mind, now: number, shown: null | string): MoveName {
  if (mind.asking) {
    return 'ask'
  }

  if (mind.crew > 0) {
    return 'conduct'
  }

  const turn =
    (shown ? mind.turns.get(shown) : undefined) ??
    [...mind.turns.values()].reduce<Turn | undefined>(
      (latest, item) => (latest && latest.touchedAt > item.touchedAt ? latest : item),
      undefined
    )

  if (turn) {
    return turn.doing
  }

  if (mind.painting) {
    return 'paint'
  }

  if (now - mind.typedAt < 2.5) {
    return 'watch'
  }

  const away = now - mind.inputAt

  return away > AWAY_AFTER ? 'sleep' : away > SIT_AFTER ? 'perch' : 'idle'
}

const PASTIMES: readonly MoveName[] = ['look', 'hum', 'polish', 'stretch']

/** Something of his own accord, now and then. `stroll` means he would like to stretch his legs. */
export function whim(
  mind: Mind,
  now: number,
  { hour, random, wanders }: { hour: number; random: () => number; wanders: boolean }
): 'stroll' | null | Reaction {
  if (now < mind.idleAt || isWorking(mind) || now - mind.inputAt > AWAY_AFTER) {
    return null
  }

  if (isQuietTime(mind, now)) {
    mind.idleAt = now + 6 + random() * 10

    return null
  }

  mind.idleAt = now + 35 + random() * 70

  if ((hour >= 23 || hour < 5) && now - mind.lateAt > LATE_EVERY) {
    mind.lateAt = now

    return { acts: ['tired', 'coffee'], say: 'late' }
  }

  return wanders && random() < 0.5 ? 'stroll' : { acts: [PASTIMES[Math.floor(random() * PASTIMES.length)]!] }
}
