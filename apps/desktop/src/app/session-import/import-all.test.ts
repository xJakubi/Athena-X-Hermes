import { beforeEach, expect, it, vi } from 'vitest'

import { foreignRequest, type ForeignSession } from './api'
import { $importRun, allClaudeChats, importAll, importOrder } from './import-all'

vi.mock('./api', () => ({ foreignRequest: vi.fn() }))

const owner = { connectionId: 'local', profile: 'default' }

const chat = (id: string, more: Partial<ForeignSession> = {}): ForeignSession => ({
  cwd: null,
  excerpt: '',
  id,
  label: 'Claude Code',
  mtime: 1,
  source: 'claude',
  title: id,
  turn_count: 2,
  ...more
})

beforeEach(() => {
  $importRun.set(null)
  vi.mocked(foreignRequest).mockReset()
})

it('imports a chat after the one that started it, and leaves out automatic runs and copies already here', () => {
  const rows = [
    chat('grandchild', { started_by: 'child' }),
    chat('child', { started_by: 'main' }),
    chat('robot', { automated: true }),
    chat('here', { imported: 'claude-here' }),
    chat('main'),
    chat('loop', { started_by: 'loop' }),
    chat('orphan', { started_by: 'gone' })
  ]

  const order = importOrder(rows).map(row => row.id)

  expect([...order].sort()).toEqual(['child', 'grandchild', 'loop', 'main', 'orphan'])
  expect(order.indexOf('main')).toBeLessThan(order.indexOf('child'))
  expect(order.indexOf('child')).toBeLessThan(order.indexOf('grandchild'))
})

it('reads every page, and one failed chat does not stop the rest', async () => {
  vi.mocked(foreignRequest).mockImplementation(async (_owner, method, params) => {
    if (method === 'list') {
      return params.offset
        ? { host: 'pc', next_offset: null, sessions: [chat('b'), chat('c')], unreadable: 0 }
        : { host: 'pc', next_offset: 50, sessions: [chat('a'), chat('b')], unreadable: 0 }
    }

    if (params.id === 'b') {
      throw new Error('too large')
    }

    return { already_imported: false, session_id: `claude-${params.id}`, subchats: 3 }
  })

  const rows = await allClaudeChats(owner)

  expect(rows.map(row => row.id)).toEqual(['a', 'b', 'c'])
  await importAll(owner, rows)
  expect($importRun.get()).toMatchObject({
    chats: 2,
    failed: [{ reason: 'too large', title: 'b' }],
    finished: true,
    subchats: 6,
    total: 3
  })
})
