/** What a finished turn has to show for itself. */
export interface Score {
  agents: number
  seconds: number
  steps: number
  tokens: number
}

export interface ScoreFigure {
  label: string
  /** Text for a share of the count from 0 to 1. */
  at: (share: number) => string
}

/** A short answer needs no applause. */
const WORTH_SHOWING_S = 8

export const worthShowing = ({ agents, seconds, steps }: Score): boolean =>
  seconds >= WORTH_SHOWING_S || steps > 1 || agents > 0

const whole = (value: number) => Math.round(value).toLocaleString('en-US')

const clock = (seconds: number): string => {
  const total = Math.round(seconds)
  const pad = (value: number) => String(value).padStart(2, '0')

  return total < 3600
    ? `${Math.floor(total / 60)}:${pad(total % 60)}`
    : `${Math.floor(total / 3600)}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`
}

/** Only what there was: no "0 agents". */
export function scoreFigures({ agents, seconds, steps, tokens }: Score): ScoreFigure[] {
  const long = seconds >= 100
  const count = (value: number, one: string, many: string): ScoreFigure[] =>
    value > 0 ? [{ at: share => whole(value * share), label: Math.round(value) === 1 ? one : many }] : []

  return [
    {
      at: share => (long ? clock(seconds * share) : whole(seconds * share)),
      label: seconds >= 3600 ? 'hours' : long ? 'minutes' : 'seconds'
    },
    ...count(agents, 'agent', 'agents'),
    ...count(steps, 'step', 'steps'),
    ...count(tokens, 'token written', 'tokens written')
  ]
}

/** How long a job with agents has to stay quiet before it counts as over. */
export const SETTLE_MS = 1500

/** The agents of this chat, asked at the moment something ends. */
export interface Agents {
  countSince: (since: number) => number
  working: () => boolean
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const outputOf = (payload: unknown): number => {
  const { output } = record(record(payload).usage)

  return typeof output === 'number' ? output : 0
}

/**
 * Counts a job from the chat's own events. Returns the score when the job is over, null when a shown score has to go,
 * and undefined when nothing changes. An answer that ends while its agents still work is not the end: the count goes on
 * through the answer that follows them. Several agents can report one after the other, each with an answer of its own, so
 * an answer that starts within `SETTLE_MS` of the last one still belongs to the same job.
 */
export function createTally(agents: Agents): (type: string, payload: unknown, now: number) => null | Score | undefined {
  let began = 0
  let steps = 0
  let written = 0
  /** The most agents seen at once: those that are done leave the chat's list before the job ends. */
  let helpers = 0
  let last: { began: number; ended: number; helpers: number; written: number } | null = null

  return (type, payload, now) => {
    if (type === 'message.start') {
      if (!began && last && now - last.ended < SETTLE_MS) {
        began = last.began
        helpers = last.helpers
        written = last.written
      } else if (!began) {
        began = now
        helpers = 0
        steps = 0
      }

      last = null

      return null
    }

    if (began) {
      helpers = Math.max(helpers, agents.countSince(began))
    }

    if (type === 'tool.complete') {
      steps += 1
    }

    if (type !== 'message.complete' || !began) {
      return undefined
    }

    const { status } = record(payload)
    const failed = status === 'error' || status === 'interrupted'

    if (!failed && agents.working()) {
      return undefined
    }

    const total = outputOf(payload)

    const score = {
      agents: helpers,
      seconds: (now - began) / 1000,
      steps,
      // The backend counts the whole chat; this job wrote what came on top. The first one seen has no "before".
      tokens: written ? Math.max(0, total - written) : 0
    }

    last = score.agents ? { began, ended: now, helpers, written } : null
    began = 0
    written = total

    return failed || !worthShowing(score) ? undefined : score
  }
}
