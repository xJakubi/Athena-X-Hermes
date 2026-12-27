import type { GatewayEvent } from '@hermes/shared'
import { computed } from 'nanostores'

import { createMetal, type Metal } from '@/app/live-stage/metal'
import { applyLiveEvent, createLiveTurn, type LiveTurn } from '@/app/live-stage/turn'
import { onGatewayEvent } from '@/contrib/events'
import { sessionsWithHydratedProjects } from '@/store/live-work-roster'
import { $portalProjectSessions } from '@/store/portal-projects'
import { $sessions, lineageAliases } from '@/store/session'
import { $storedIdByRuntime } from '@/store/stored-id-by-runtime'

/** One real thing that happened in a chat: to one of its agents, or to the chat itself (`agentId` null). */
export interface LiveBeat {
  agentId: null | string
  /** How much the light line gets. */
  fuel: number
  /** 0..1, how bright the metal flashes. Single words of a stream only feed the line. */
  light: number
  runtimeId: string
}

interface Track {
  turn: LiveTurn
  /** How its last turn ended, in a word. */
  ended: string
  heardAt: number
}

const BEATS: Record<string, readonly [light: number, fuel: number]> = {
  'message.complete': [0.8, 0],
  'message.delta': [0, 0.06],
  'message.start': [0.7, 0.4],
  'reasoning.delta': [0, 0.06],
  'subagent.complete': [1, 0],
  'subagent.progress': [0.35, 0.25],
  'subagent.start': [1, 0.5],
  'subagent.thinking': [0.35, 0.25],
  'subagent.tool': [1, 0.55],
  'tool.complete': [0.5, 0.25],
  'tool.start': [1, 0.55]
}

const ENDED: Record<string, string> = { error: 'Failed', interrupted: 'Stopped' }

const tracks = new Map<string, Track>()
const listeners = new Set<(beat: LiveBeat) => void>()
/** The turn's reader also moves the message box's metal. There is none here. */
const noMetal: Metal = createMetal()

const field = (payload: unknown, name: string): string => {
  const value = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>)[name] : undefined

  return typeof value === 'string' ? value : ''
}

function hear(event: GatewayEvent): void {
  const { payload, session_id: runtimeId, type } = event

  if (!runtimeId || event.replayed) {
    return
  }

  const agentId = type.startsWith('subagent.') ? field(payload, 'subagent_id') : null

  if (agentId === null) {
    const track = tracks.get(runtimeId) ?? { ended: '', heardAt: 0, turn: createLiveTurn() }
    track.heardAt = Date.now()
    track.ended = type === 'message.complete' ? (ENDED[field(payload, 'status')] ?? 'Finished') : ''
    applyLiveEvent(track.turn, noMetal, event, performance.now() / 1000)

    if (type === 'message.complete') {
      track.turn = createLiveTurn()
    }

    tracks.set(runtimeId, track)
  }

  const beat = BEATS[type]

  if (beat && agentId !== '') {
    const [light, fuel] = beat

    for (const listener of listeners) {
      listener({ agentId, fuel, light, runtimeId })
    }
  }
}

/** One list going and another coming (a search starts) is no reason to forget what every chat was doing. */
const FORGET_MS = 1000

let users = 0
let hush: (() => void) | undefined

/** Listens for as long as a chat list is on screen, so a chat's first step is known before its windows open. */
export function startFeed(): () => void {
  users += 1
  hush ??= onGatewayEvent('*', hear)

  return () => {
    users -= 1
    setTimeout(() => {
      if (!users) {
        hush?.()
        hush = undefined
        tracks.clear()
      }
    }, FORGET_MS)
  }
}

export function onBeat(listener: (beat: LiveBeat) => void): () => void {
  listeners.add(listener)

  return () => void listeners.delete(listener)
}

export const trackOf = (runtimeId: null | string): Track | undefined =>
  runtimeId === null ? undefined : tracks.get(runtimeId)

/** Every id a row can go by, to the running sessions behind it. */
export const $runtimesByRow = computed(
  [$storedIdByRuntime, $sessions, $portalProjectSessions],
  (bindings, sessions, projects) => {
    const rows = sessionsWithHydratedProjects(sessions, projects)
    const found: Record<string, string[]> = {}

    for (const [runtimeId, storedId] of Object.entries(bindings)) {
      for (const alias of lineageAliases(storedId ?? runtimeId, rows)) {
        ;(found[alias] ??= []).push(runtimeId)
      }
    }

    return found
  }
)

/** The running session behind a row; of several, the one heard of last. */
export function runtimeOf(rowId: string): null | string {
  const ids = $runtimesByRow.get()[rowId] ?? []

  return ids.reduce<null | string>(
    (best, id) => (best === null || (tracks.get(id)?.heardAt ?? 0) > (tracks.get(best)?.heardAt ?? 0) ? id : best),
    null
  )
}
