import { describe, expect, it } from 'vitest'

import type { SubagentProgress, SubagentStatus } from '@/store/subagents'

import { bodiesOf, boxTop, createMetal, MAX_DROPS, type Metal, type Placed, settle, stepMetal } from './metal'
import { mayPeek, placeOf, workOf } from './places'
import { agentLine, applyLiveEvent, createLiveTurn, latestSentence, snapshotTurn } from './turn'

const agent = (id: string, status: SubagentStatus): SubagentProgress => ({
  filesRead: [],
  filesWritten: [],
  goal: id,
  id,
  parentId: null,
  startedAt: 0,
  status,
  stream: [],
  taskCount: 1,
  taskIndex: 0,
  updatedAt: 0
})

const run = (metal: Metal, seconds: number) => {
  for (let frame = 0; frame < seconds * 60; frame += 1) {
    stepMetal(metal, 1 / 60)
  }
}

const placed = (id: string, changes: Partial<Placed> = {}): Placed => ({
  fate: 'working',
  id,
  place: 'files',
  touched: 0,
  ...changes
})

describe('live turn', () => {
  it('follows the phases of a turn and keeps the thought readable across tools', () => {
    const turn = createLiveTurn()
    const metal = createMetal()

    applyLiveEvent(turn, metal, { payload: { text: 'First idea.' }, type: 'reasoning.delta' }, 1)
    expect(turn.phase).toBe('thinking')

    applyLiveEvent(
      turn,
      metal,
      { payload: { args: { path: 'src/a.ts' }, name: 'read_file', tool_id: 't1' }, type: 'tool.start' },
      2
    )
    expect(snapshotTurn(turn)).toMatchObject({ phase: 'working', tools: [{ detail: 'src/a.ts', id: 't1' }] })

    applyLiveEvent(
      turn,
      metal,
      { payload: { name: 'read_file', result: { error: 'missing' }, tool_id: 't1' }, type: 'tool.complete' },
      3
    )
    expect(snapshotTurn(turn)).toMatchObject({ phase: 'waiting', tools: [{ endedAt: 3, failed: true }], toolsDone: 1 })

    applyLiveEvent(turn, metal, { payload: { text: 'Second idea.' }, type: 'reasoning.delta' }, 4)
    expect(turn.thought).toBe('First idea.\nSecond idea.')
  })

  it('starts a new paragraph after a tool even when the spinner turned first', () => {
    const turn = createLiveTurn()
    const metal = createMetal()
    const events = [
      { payload: { text: 'Check the ' }, type: 'reasoning.delta' },
      { payload: { text: 'pinned rows.' }, type: 'reasoning.delta' },
      { payload: { name: 'terminal', tool_id: 't1' }, type: 'tool.start' },
      { payload: { name: 'terminal', tool_id: 't1' }, type: 'tool.complete' },
      { payload: { text: 'pondering…' }, type: 'thinking.delta' },
      { payload: { text: 'This splits cleanly.' }, type: 'reasoning.delta' }
    ]

    events.forEach((event, at) => applyLiveEvent(turn, metal, event, at))

    expect(turn.thought).toBe('Check the pinned rows.\nThis splits cleanly.')
    expect(latestSentence(turn.thought)).toBe('This splits cleanly.')
  })

  it('never shows the CLI spinner words as the model’s reasoning', () => {
    const turn = createLiveTurn()

    applyLiveEvent(turn, createMetal(), { payload: { text: 'pondering…' }, type: 'thinking.delta' }, 1)

    expect(turn).toMatchObject({ phase: 'thinking', thought: '' })
  })

  it('names a subagent’s spinner line for what it is and leaves real lines alone', () => {
    for (const spinner of [
      '(•_•) synthesizing...',
      '٩(๑❛ᴗ❛๑)۶ brainstorming...',
      '◉_◉ brainstorming...',
      '( •_•)>⌐■-■ pondering...'
    ]) {
      expect(agentLine(spinner)).toBe('Thinking')
    }

    for (const real of ['Terminal("sleep 3")', 'Reading the query plan...', 'I should check the index first.']) {
      expect(agentLine(real)).toBe(real)
    }
  })

  it('shows the newest sentence from its start', () => {
    expect(latestSentence('First one. Then the second, still going')).toBe('Then the second, still going')
    expect(latestSentence('')).toBe('')
  })

  it('stays working while a parallel tool is still running', () => {
    const turn = createLiveTurn()
    const metal = createMetal()

    for (const id of ['a', 'b']) {
      applyLiveEvent(turn, metal, { payload: { name: 'terminal', tool_id: id }, type: 'tool.start' }, 1)
    }

    applyLiveEvent(turn, metal, { payload: { name: 'terminal', tool_id: 'a' }, type: 'tool.complete' }, 2)

    expect(turn.phase).toBe('working')
  })
})

describe('metal', () => {
  it('sends a drop to the place of its work, opens it there and moves it when the work changes', () => {
    const metal = createMetal()

    settle(metal, [placed('a'), placed('b', { place: 'terminal' })])
    run(metal, 4)

    const [a, b] = metal.drops
    expect(metal.columns.map(column => column.place)).toEqual(['files', 'terminal'])
    expect(Math.hypot(a!.x - a!.home.x, a!.y - a!.home.y)).toBeLessThan(6)
    expect([a!.opened, b!.opened]).toEqual([1, 1])
    expect(a!.x).toBeLessThan(b!.x)

    settle(metal, [placed('a', { place: 'web' }), placed('b', { place: 'terminal' })])
    run(metal, 0.3)
    expect(a!.opened).toBeLessThan(1)
    run(metal, 4)
    expect(a!.x).toBeGreaterThan(b!.x)
    expect(a!.opened).toBe(1)
  })

  it('takes a finished drop back into the box with a flash of light', () => {
    const metal = createMetal()

    settle(metal, [placed('a')])
    run(metal, 2)
    settle(metal, [placed('a', { fate: 'done' })])

    let brightest = 0

    for (let frame = 0; frame < 120; frame += 1) {
      stepMetal(metal, 1 / 60)
      brightest = Math.max(brightest, metal.flash)
    }

    expect(metal.drops).toEqual([])
    expect(brightest).toBeGreaterThan(0.3)
  })

  it('never brings back work that was over before it was seen', () => {
    const metal = createMetal()

    settle(metal, [placed('a', { fate: 'done' })])
    expect(metal.drops).toEqual([])
  })

  it('keeps every window apart and above the box, and shows the busiest when there are too many', () => {
    const metal = createMetal()
    const places = ['files', 'terminal', 'web'] as const

    settle(
      metal,
      Array.from({ length: 32 }, (_, index) => placed(`d${index}`, { place: places[index % 3], touched: index }))
    )

    const open = metal.drops.filter(drop => drop.home.open)

    expect(open.length).toBeGreaterThan(5)
    expect(open.length).toBeLessThan(32)
    expect(open.some(drop => drop.id === 'd31')).toBe(true)

    for (const drop of metal.drops) {
      expect(drop.home.y + drop.home.hh).toBeLessThan(boxTop(metal))

      for (const other of metal.drops) {
        if (other !== drop) {
          const apart =
            Math.abs(other.home.x - drop.home.x) >= other.home.hw + drop.home.hw - 0.5 ||
            Math.abs(other.home.y - drop.home.y) >= other.home.hh + drop.home.hh - 0.5

          expect(apart, `${drop.id} over ${other.id}`).toBe(true)
        }
      }
    }
  })

  it('stands every drop in one row when there is no room for windows', () => {
    const metal = createMetal()
    metal.row = { width: 60, x: 300, y: 20 }

    settle(metal, [placed('a'), placed('b', { place: 'web' }), placed('c')])

    expect(metal.columns).toEqual([])
    expect(metal.drops.map(drop => [drop.home.x, drop.home.y, drop.home.open])).toEqual([
      [310, 20, false],
      [330, 20, false],
      [350, 20, false]
    ])
  })

  it('settles after a long stall and never asks the shader for more than it draws', () => {
    const metal = createMetal()

    settle(
      metal,
      Array.from({ length: 80 }, (_, index) => placed(`d${index}`))
    )
    stepMetal(metal, 30)
    run(metal, 4)

    expect(bodiesOf(metal).length).toBeLessThanOrEqual(MAX_DROPS)
    expect(metal.drops.every(drop => Number.isFinite(drop.x) && drop.x > 0 && drop.x < metal.width)).toBe(true)
  })
})

describe('places', () => {
  it('knows where each tool works', () => {
    expect(
      ['read_file', 'search_files', 'patch', 'terminal', 'execute_code', 'web_search', 'browser_exec', 'todo_list'].map(
        placeOf
      )
    ).toEqual(['files', 'files', 'files', 'terminal', 'terminal', 'web', 'web', 'other'])
  })

  it('stays with a tool while its result is thought about, then goes back to thinking', () => {
    const working: SubagentProgress = {
      ...agent('a', 'running'),
      currentTool: 'read_file',
      work: { line: 40, path: 'C:/work/src/app.ts', text: '' },
      stream: [
        { at: 1000, kind: 'tool', text: 'Read File("app.ts")' },
        { at: 2000, kind: 'thinking', text: 'So that is it.' }
      ]
    }

    expect(workOf(working, 3000, line => line)).toMatchObject({
      detail: 'app.ts',
      file: { line: 40, path: 'C:/work/src/app.ts' },
      place: 'files'
    })
    expect(workOf(working, 9000, line => line)).toMatchObject({
      detail: 'So that is it.',
      file: null,
      place: 'thinking'
    })
    expect(workOf(agent('b', 'queued'), 0, line => line)).toMatchObject({ detail: 'Queued', place: 'thinking' })
  })

  it('looks into files but never into ones that hold secrets', () => {
    const at = (path: string) => mayPeek({ line: 1, path, text: '' })

    expect(['src/my app/main.ts', 'C:\\work\\a.py'].map(at)).toEqual([true, true])
    expect(['src', '.env', 'app/.env.local', 'id.pem', 'auth/credentials.json'].some(at)).toBe(false)
    expect(mayPeek(null)).toBe(false)
  })

  it('keeps what a tool of the agent itself writes', () => {
    const turn = createLiveTurn()
    const args = { new_string: 'const a = 1', path: 'src/a.ts' }

    applyLiveEvent(turn, createMetal(), { payload: { args, name: 'patch', tool_id: 't' }, type: 'tool.start' }, 1)

    expect(turn.tools[0]!.file).toEqual({ line: 1, path: 'src/a.ts', text: 'const a = 1' })
  })
})
