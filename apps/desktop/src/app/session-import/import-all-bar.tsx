import './import-all-bar.css'

import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'

import { Button } from '@/components/ui/button'
import type { SessionOwnerRoute } from '@/store/session-request-router'

import { $importRun, allClaudeChats, importAll, importOrder } from './import-all'

const count = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`

/** Every Claude Code chat at once, with the subagent chats inside it. */
export function ImportAllBar({ owner }: { owner: SessionOwnerRoute }) {
  const run = useStore($importRun)
  const running = run?.finished === false

  const found = useQuery({
    queryFn: ({ signal }) => allClaudeChats(owner, signal),
    queryKey: ['foreign-all', owner.connectionId, owner.profile],
    retry: false
  })

  if (running) {
    const at = run.chats + run.failed.length

    return (
      <div aria-live="polite" className="import-all">
        <p>
          <b>{`Importing ${Math.min(at + 1, run.total)} of ${run.total}`}</b>
          <span>{run.current}</span>
        </p>
        <progress max={run.total} value={at} />
      </div>
    )
  }

  const rows = found.data ?? []
  const left = importOrder(rows)
  const automated = rows.filter(row => row.automated).length
  const subchats = left.reduce((sum, row) => sum + (row.subchats ?? 0), 0)

  if (!run && !left.length) {
    return null
  }

  return (
    <div aria-live="polite" className="import-all">
      <p>
        <b>
          {run
            ? `Imported ${count(run.chats, 'chat')} and ${count(run.subchats, 'subchat')}`
            : `${count(left.length, 'Claude Code chat')} with ${count(subchats, 'subchat')}`}
        </b>
        <span>
          {run?.failed.length
            ? `Not imported: ${run.failed.map(({ reason, title }) => `${title} (${reason})`).join(', ')}`
            : run
              ? 'They are in your chat list, by the date you last used them.'
              : automated
                ? `${count(automated, 'automatic run')} left out. You can still pick them below.`
                : 'Your Claude Code files stay as they are.'}
        </span>
      </p>
      {left.length > 0 && (
        <Button onClick={() => void importAll(owner, rows)}>{run ? 'Try again' : 'Import all'}</Button>
      )}
    </div>
  )
}
