import { atom } from 'nanostores'

import { queryClient } from '@/lib/query-client'
import type { SessionOwnerRoute } from '@/store/session-request-router'

import { type ForeignImportResult, type ForeignPage, foreignRequest, type ForeignSession } from './api'

export interface ImportRun {
  chats: number
  current: string
  failed: { reason: string; title: string }[]
  finished: boolean
  subchats: number
  total: number
}

/** The import in progress, or the last one: it goes on when the page is closed. */
export const $importRun = atom<ImportRun | null>(null)

export async function allClaudeChats(owner: SessionOwnerRoute, signal?: AbortSignal): Promise<ForeignSession[]> {
  const rows = new Map<string, ForeignSession>()

  for (let offset: null | number = 0; offset !== null;) {
    const page: ForeignPage = await foreignRequest(owner, 'list', { limit: 50, offset, source: 'claude' }, signal)

    page.sessions.forEach(row => rows.set(row.id, row))
    offset = page.next_offset
  }

  return [...rows.values()]
}

/** What is left to import. A chat comes after the one that started it, so the sidebar can nest it there. */
export function importOrder(rows: readonly ForeignSession[]): ForeignSession[] {
  const byId = new Map(rows.map(row => [row.id, row]))

  const depth = (row: ForeignSession, seen = new Set<string>()): number => {
    const starter = row.started_by ? byId.get(row.started_by) : undefined

    return starter && !seen.has(row.id) ? 1 + depth(starter, seen.add(row.id)) : 0
  }

  return rows.filter(row => !row.automated && !row.imported).sort((a, b) => depth(a) - depth(b))
}

export async function importAll(owner: SessionOwnerRoute, rows: readonly ForeignSession[]): Promise<void> {
  if ($importRun.get()?.finished === false) {
    return
  }

  const order = importOrder(rows)
  let run: ImportRun = { chats: 0, current: '', failed: [], finished: false, subchats: 0, total: order.length }
  const show = (next: Partial<ImportRun>) => $importRun.set((run = { ...run, ...next }))

  for (const row of order) {
    show({ current: row.title })

    try {
      const done = await foreignRequest<ForeignImportResult>(owner, 'import', { id: row.id })

      show({ chats: run.chats + 1, subchats: run.subchats + (done.subchats ?? 0) })
    } catch (error) {
      show({
        failed: [...run.failed, { reason: error instanceof Error ? error.message : String(error), title: row.title }]
      })
    }
  }

  show({ current: '', finished: true })

  for (const key of ['sessions', 'foreign-sessions', 'foreign-all', 'foreign-preview']) {
    void queryClient.invalidateQueries({ queryKey: [key] })
  }
}
