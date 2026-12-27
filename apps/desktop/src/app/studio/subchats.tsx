import './skill-strip.css'

import type { SubchatRow } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { useSessionView } from '@/app/chat/session-view'
import { resolveSessionOwner } from '@/app/session/hooks/use-session-actions/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SearchField } from '@/components/ui/search-field'
import { $gateway } from '@/store/gateway'
import { $gatewayState } from '@/store/session'
import { requestForSessionProfile } from '@/store/session-request-router'
import { openSessionInNewWindow } from '@/store/windows'

async function fetchSubchats(sessionId: string): Promise<SubchatRow[]> {
  const gateway = $gateway.get()

  if (!gateway) {
    return []
  }

  const result = await requestForSessionProfile<{ subchats: SubchatRow[] }>(
    await resolveSessionOwner(sessionId),
    (method, params) => gateway.request(method, params),
    'session.subchats',
    { session_id: sessionId }
  )

  return result.subchats
}

const day = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** Beside the skills: the subagent chats this chat has had, each one readable in its own window. */
export function Subchats() {
  const sessionId = useStore(useSessionView().$storedId)
  const connected = useStore($gatewayState) === 'open'
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [loaded, setLoaded] = useState<{ rows: SubchatRow[]; sessionId: string } | null>(null)

  useEffect(() => {
    if (!sessionId || !connected) {
      return
    }

    let stale = false

    void fetchSubchats(sessionId).then(
      rows => !stale && setLoaded({ rows, sessionId }),
      // An older backend cannot list them.
      () => !stale && setLoaded(null)
    )

    return () => {
      stale = true
    }
    // Opening the list reads it again: subagents may have finished since.
  }, [connected, open, sessionId])

  const rows = loaded && loaded.sessionId === sessionId ? loaded.rows : []

  if (!sessionId || !rows.length) {
    return null
  }

  const wanted = query.trim().toLowerCase()
  const shown = rows.filter(row => row.title.toLowerCase().includes(wanted))

  return (
    <div className="skill-strip">
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger>{`${rows.length} subchat${rows.length === 1 ? '' : 's'}`}</PopoverTrigger>
        <PopoverContent align="start" className="skill-panel subchat-panel" side="top">
          <SearchField onChange={setQuery} placeholder="Search subchats" value={query} />
          <ul>
            {shown.map(row => (
              <li key={row.id}>
                <button
                  onClick={() => void openSessionInNewWindow(row.id, { parentSessionId: sessionId, watch: true })}
                  type="button"
                >
                  <b>{row.title}</b>
                  <span>{`${day(row.started_at)} · ${row.message_count} messages`}</span>
                </button>
              </li>
            ))}
            {!shown.length && <li className="skill-none">No subchat matches that.</li>}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  )
}
