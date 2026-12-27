import { $imageJob, $imageRecords } from '@/app/image-studio/images-store'
import { onGatewayEvent } from '@/contrib/events'
import { $activeSessionId } from '@/store/session'
import { $attentionSessionIds, $workingSessionIds } from '@/store/session-states'
import { $subagentsBySession, activeSubagentCount } from '@/store/subagents'

import { $companion, $heardTone } from './companion-store'
import { answer, hear, type Mind, notice, type Reaction } from './mind'

const EDITABLE = 'textarea, input, [contenteditable="true"]'
/** A turn this quiet, in a chat nobody runs any more, ended without telling us. */
const STALE_AFTER = 180

export const shownSession = (): null | string => $activeSessionId.get()

export function forgetStaleTurns(mind: Mind, now: number): void {
  if ($workingSessionIds.get().length === 0) {
    for (const [id, turn] of mind.turns) {
      if (now - turn.touchedAt > STALE_AFTER) {
        mind.turns.delete(id)
      }
    }
  }
}

/** Everything he can notice. Only facts the app already has; nothing here asks the server or a model. */
export function openSenses(mind: Mind, clock: () => number, react: (reaction: null | Reaction) => void): () => void {
  const listening = new AbortController()
  const { signal } = listening
  let paintingSince = 0
  let newest = $imageRecords.get()[0]?.id

  const closers = [
    onGatewayEvent('*', event => react(hear(mind, event, clock()))),

    $heardTone.listen(heard => {
      if (heard) {
        mind.inputAt = clock()
        mind.typedAt = Number.NEGATIVE_INFINITY
        react(answer(heard.tone, $companion.get().cheeky))
      }
    }),

    $attentionSessionIds.subscribe(ids => {
      if (ids.length > 0 && !mind.asking) {
        react({ acts: [], say: 'ask' })
      }

      mind.asking = ids.length > 0
    }),

    $subagentsBySession.subscribe(sessions => {
      mind.crew = Object.values(sessions).reduce((sum, agents) => sum + activeSubagentCount(agents), 0)
    }),

    // Connection lost or a chat closed half way: no chat runs, so neither does he.
    $workingSessionIds.listen(ids => {
      if (ids.length === 0) {
        mind.turns.clear()
      }
    }),

    $imageJob.subscribe(job => {
      if (job && !mind.painting) {
        paintingSince = clock()
        newest = $imageRecords.get()[0]?.id
      } else if (!job && mind.painting) {
        const made = $imageRecords.get()[0]?.id !== newest
        const seconds = clock() - paintingSince
        mind.repliedAt = clock()
        react(made ? { acts: ['deliver'], seconds } : { acts: ['poked'] })
      }

      mind.painting = Boolean(job)
    })
  ]

  // Not `scroll`: the chat scrolls by itself while a reply is written.
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focus'] as const) {
    window.addEventListener(
      type,
      event => {
        const typing =
          event instanceof KeyboardEvent &&
          (event.key.length === 1 || event.key === 'Backspace') &&
          event.target instanceof Element &&
          event.target.closest(EDITABLE)

        react(notice(mind, typing ? 'type' : type === 'wheel' ? 'scroll' : 'move', clock()))
      },
      { capture: true, passive: true, signal }
    )
  }

  return () => {
    listening.abort()

    for (const close of closers) {
      close()
    }
  }
}
