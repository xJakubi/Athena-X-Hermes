import { describe, expect, it } from 'vitest'

import { createMetal } from '@/app/live-stage/metal'
import { applyLiveEvent, createLiveTurn } from '@/app/live-stage/turn'
import type { SubagentProgress, SubagentStreamEntry } from '@/store/subagents'

import {
  agentNow,
  type AgentNow,
  finishedSentence,
  HOLD_MS,
  type LiveWindow,
  MAX_AGENTS,
  type Now,
  ownStep,
  planShare,
  shortStep,
  SHOWN_OVER_MS,
  stepWindows
} from './windows'

const agent = (id: string, changes: Partial<AgentNow> = {}): AgentNow => ({
  active: true,
  failed: false,
  id,
  place: 'Files',
  startedAt: Number(id.replace(/\D/g, '')) || 0,
  text: 'shop.ts',
  title: `Agent ${id}`,
  ...changes
})

const now = (changes: Partial<Now> = {}): Now => {
  const agents = changes.agents ?? []

  return {
    activeCount: agents.filter(each => each.active).length,
    agents,
    own: { active: true, place: '', progress: null, text: 'Working' },
    pointer: 'away',
    ...changes
  }
}

const idle = { active: false, place: '', progress: null, text: 'Finished' }
const ids = (windows: readonly LiveWindow[]) => windows.map(window => window.id)
const closing = (windows: readonly LiveWindow[]) => ids(windows.filter(window => window.closing))
const crew = (count: number) => Array.from({ length: count }, (_, index) => agent(`a${index + 1}`))

describe('which windows a chat has', () => {
  it('shows its own step, then up to four agents, oldest first, then how many more there are', () => {
    const { windows } = stepWindows([], now({ agents: crew(MAX_AGENTS + 3).reverse() }), 0)

    expect(ids(windows)).toEqual(['own', 'a1', 'a2', 'a3', 'a4', 'more'])
    expect(windows.at(-1)?.text).toBe('and 3 more')
  })

  it('has none for a chat that does nothing, and none for agents that were over before it looked', () => {
    expect(stepWindows([], now({ own: idle }), 0).windows).toEqual([])
    expect(stepWindows([], now({ agents: [agent('a1', { active: false })], own: idle }), 0).windows).toEqual([])
  })

  it('says how many agents are at work when the backend counts them but does not name them', () => {
    const { windows } = stepWindows([], now({ activeCount: 3, own: idle }), 0)

    expect(windows.map(window => window.text)).toEqual(['3 agents at work'])
  })

  it('hands back the same windows while nothing changes, and only the changed one as a new object', () => {
    const first = stepWindows([], now({ agents: crew(2) }), 0).windows
    expect(stepWindows(first, now({ agents: crew(2) }), 500).windows).toBe(first)

    const next = stepWindows(first, now({ agents: [agent('a1'), agent('a2', { text: 'cart.ts' })] }), 500).windows
    expect(next[1]).toBe(first[1])
    expect(next[2]).toMatchObject({ id: 'a2', text: 'cart.ts' })
  })

  it('keeps the windows where they are when a new agent comes, however old it is', () => {
    const first = stepWindows([], now({ agents: [agent('a5')] }), 0).windows

    expect(ids(stepWindows(first, now({ agents: [agent('a1'), agent('a5')] }), 0).windows)).toEqual(['own', 'a5', 'a1'])
  })

  it('leaves out the stand-in for an agent that is about to report itself', () => {
    const standIn = agent('delegate-tool:t1:0', { startedAt: 1000 })
    const early = stepWindows([], now({ agents: [standIn] }), 1100)

    expect(ids(early.windows)).toEqual(['own'])
    expect(ids(stepWindows(early.windows, now({ agents: [standIn] }), early.wakeAt).windows)).toContain(standIn.id)
  })
})

describe('a window that is over', () => {
  const open = stepWindows([], now({ agents: crew(5) }), 0).windows
  const done = [agent('a1', { active: false, place: '', text: 'Done' }), ...crew(5).slice(1)]

  it('says so for a moment, then folds and makes room for the next agent', () => {
    const said = stepWindows(open, now({ agents: done }), 1000)

    expect(said.windows[1]).toMatchObject({ closing: false, id: 'a1', state: 'done', text: 'Done' })
    expect(said.wakeAt).toBe(1000 + SHOWN_OVER_MS)

    const folded = stepWindows(said.windows, now({ agents: done }), said.wakeAt)

    expect(closing(folded.windows)).toEqual(['a1', 'more'])
    expect(ids(folded.windows)).toEqual(['own', 'a1', 'a2', 'a3', 'a4', 'a5', 'more'])
  })

  it('tells a failure from an end', () => {
    const failed = [agent('a1', { active: false, failed: true, text: 'Failed' })]

    expect(stepWindows(open, now({ agents: failed }), 0).windows[1]).toMatchObject({ state: 'failed', text: 'Failed' })
  })

  it('waits while the mouse is over the sidebar, but not longer than four seconds', () => {
    const due = 1000 + SHOWN_OVER_MS
    const over = now({ agents: done, pointer: 'over' })
    const said = stepWindows(open, over, 1000).windows
    const held = stepWindows(said, over, due + HOLD_MS - 1)

    expect(closing(held.windows)).toEqual([])
    expect(held.wakeAt).toBeLessThan(due + HOLD_MS + 500)
    expect(closing(stepWindows(held.windows, now({ agents: done }), due + 100).windows)).toContain('a1')
    expect(closing(stepWindows(held.windows, over, due + HOLD_MS).windows)).toContain('a1')
  })

  it('opens and closes nothing while a mouse button is down', () => {
    const down = now({ agents: [...done, agent('a9')], pointer: 'down' })
    const said = stepWindows(open, down, 1000).windows

    expect(closing(stepWindows(said, down, 60_000).windows)).toEqual([])
    expect(stepWindows([], down, 0).windows).toEqual([])
    expect(stepWindows([], down, 0).wakeAt).toBeLessThan(1000)
  })

  it("goes when its agent is no longer known, and the chat's own when its turn is over", () => {
    expect(closing(stepWindows(open, now({ agents: crew(5).slice(1) }), 0).windows)).toContain('a1')

    const ended = stepWindows(open, now({ agents: crew(5), own: idle }), 0)
    expect(ended.windows[0]).toMatchObject({ state: 'done', text: 'Finished' })
    expect(closing(stepWindows(ended.windows, now({ agents: crew(5), own: idle }), SHOWN_OVER_MS).windows)).toEqual([
      'own'
    ])
  })

  it('opens again when the chat goes on while it folds', () => {
    const shut = open.map(window => ({ ...window, closing: true }))

    expect(stepWindows(shut, now({ agents: crew(5) }), 0).windows[0]).toMatchObject({ closing: false, due: null })
  })
})

describe('what a window says', () => {
  const turnOf = (...events: { payload?: unknown; type: string }[]) => {
    const turn = createLiveTurn()
    events.forEach((event, index) => applyLiveEvent(turn, createMetal(), event, index))

    return turn
  }

  const start = (name: string, context: string) => ({ payload: { context, name, tool_id: name }, type: 'tool.start' })
  const end = (name: string) => ({ payload: { name, tool_id: name }, type: 'tool.complete' })

  it("names the place and the thing of the chat's own tool", () => {
    expect(ownStep(turnOf(start('read_file', 'C:/work/shop/src/cart.ts')), 1, 0)).toEqual({
      place: 'Files',
      text: 'cart.ts'
    })
    expect(ownStep(turnOf(start('terminal', 'npm test')), 1, 0)).toEqual({ place: 'Terminal', text: 'npm test' })
  })

  it('keeps a tool that was over at once long enough to read it', () => {
    const turn = turnOf(start('terminal', 'npm test'), end('terminal'))

    expect(ownStep(turn, 1, 0).text).toBe('npm test')
    expect(ownStep(turn, 5, 0).text).toBe('Waiting for the model')
  })

  it("lets the agents' windows stand for the tool that started them", () => {
    expect(ownStep(turnOf(start('delegate_task', 'three jobs')), 1, 3).text).toBe('Waiting for its agents')
  })

  it('says only that it works while it has heard nothing', () => {
    expect(ownStep(undefined, 0, 0)).toEqual({ place: '', text: 'Working' })
  })

  it('shows thoughts by whole sentences', () => {
    expect(finishedSentence('The list is long. I should **load it** in parts. Then the pic')).toBe(
      'I should load it in parts.'
    )
    expect(finishedSentence('**Looking at the shop**\nIt loads')).toBe('Looking at the shop')
    expect(finishedSentence('It takes 3.')).toBe('')
    expect(ownStep(turnOf({ payload: { text: 'Half a thou' }, type: 'reasoning.delta' }), 1, 0)).toEqual({
      place: '',
      text: 'Thinking'
    })
  })

  it('cuts a step down to what fits', () => {
    expect(shortStep('files', 'C:\\My Work\\shop\\cart.ts')).toBe('cart.ts')
    expect(shortStep('files', 'Read File')).toBe('Read File')
    expect(shortStep('web', 'https://www.example.com/prices')).toBe('example.com/prices')
    expect(shortStep('terminal', 'cd src/shop\nnpm test')).toBe('cd src/shop')
  })

  it("reads an agent's step from its newest tool, and its end from its status", () => {
    const at = 50_000
    const tool: SubagentStreamEntry = { at, kind: 'tool', text: 'Read File("src/shop/cart.ts")' }

    const progress: SubagentProgress = {
      currentTool: 'read_file',
      filesRead: [],
      filesWritten: [],
      goal: 'Read the shop code\nand report',
      id: 'a1',
      parentId: null,
      sessionId: 'child',
      startedAt: 1,
      status: 'running',
      stream: [tool],
      taskCount: 1,
      taskIndex: 0,
      updatedAt: at
    }

    expect(agentNow(progress, at)).toMatchObject({
      active: true,
      place: 'Files',
      sessionId: 'child',
      text: 'cart.ts',
      title: 'Read the shop code'
    })
    expect(agentNow({ ...progress, status: 'queued' }, at).text).toBe('Queued')
    expect(agentNow({ ...progress, stream: [] }, at).text).toBe('Starting')
    expect(agentNow({ ...progress, status: 'interrupted' }, at)).toMatchObject({ active: false, text: 'Stopped' })
  })

  it("takes how far it is from the chat's plan, where it has one", () => {
    expect(planShare('3/4')).toBe(0.75)
    expect(planShare(undefined)).toBeNull()
    expect(planShare('0/0')).toBeNull()
  })
})
