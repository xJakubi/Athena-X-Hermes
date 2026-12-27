import { describe, expect, it } from 'vitest'

import { answer, AWAY_AFTER, createMind, hear, isQuietTime, type Mind, notice, steady, toolMove, whim } from './mind'
import { createTravel } from './travel'
import { createVoice } from './words'

const ID = 's1'
const event = (type: string, payload: unknown = {}, session_id = ID) => ({ payload, session_id, type })

/** One turn from start to end, and what he makes of its end. */
function turn(
  mind: Mind,
  { at = 0, seconds, status = 'complete', tools = 0 }: { at?: number; seconds: number; status?: string; tools?: number }
) {
  hear(mind, event('message.start'), at)

  for (let index = 0; index < tools; index += 1) {
    hear(mind, event('tool.start', { name: 'terminal' }), at + 1)
    hear(mind, event('tool.complete', { result: {} }), at + 1)
  }

  return hear(mind, event('message.complete', { status }), at + seconds)
}

describe('mind', () => {
  it.each([
    ['terminal', 'build'],
    ['execute_code', 'build'],
    ['read_file', 'read'],
    ['vision_analyze', 'read'],
    ['web_search', 'search'],
    ['browser_exec', 'search'],
    ['write_file', 'type'],
    ['patch', 'type'],
    ['image_generate', 'paint'],
    ['delegate_task', 'conduct'],
    ['mcp__something_odd', 'build']
  ])('acts out %s as %s', (name, move) => expect(toolMove(name)).toBe(move))

  it('follows the turn: thinks, uses the tool, writes', () => {
    const mind = createMind(0)
    const now = () => steady(mind, 1, ID)

    hear(mind, event('message.start'), 0)
    expect(now()).toBe('think')
    hear(mind, event('tool.start', { name: 'read_file' }), 1)
    expect(now()).toBe('read')
    hear(mind, event('message.delta', { text: 'a' }), 1)
    expect(now()).toBe('type')
  })

  it('reacts as big as the job was', () => {
    expect(turn(createMind(0), { seconds: 5 })?.acts).toEqual(['nod'])
    expect(turn(createMind(0), { seconds: 40, tools: 4 })?.acts).toEqual(['deliver'])
    expect(turn(createMind(0), { seconds: 400, tools: 4 })).toEqual({ acts: ['flip'], say: 'long', seconds: 400 })
    expect(turn(createMind(0), { seconds: 5, status: 'interrupted' })?.acts).toEqual(['poked'])
    expect(turn(createMind(0), { seconds: 5, status: 'error' })?.acts).toEqual(['fail'])
  })

  it('takes one failed tool as part of the work, and three in a row as a bad day', () => {
    const mind = createMind(0)
    const fail = () => hear(mind, event('tool.complete', { result: { error: 'no' } }), 1)

    hear(mind, event('message.start'), 0)
    expect([fail(), fail()]).toEqual([null, null])
    expect(fail()?.acts).toEqual(['fail'])
  })

  it('reports an error once, though it arrives as two events', () => {
    const mind = createMind(0)
    hear(mind, event('message.start'), 0)

    expect(hear(mind, event('error'), 1)?.acts).toEqual(['fail'])
    expect(hear(mind, event('message.complete', { status: 'error' }), 1)).toBeNull()
  })

  it('goes by the chat on screen, then by the latest other one', () => {
    const mind = createMind(0)
    hear(mind, event('tool.start', { name: 'terminal' }, 'shown'), 1)
    hear(mind, event('tool.start', { name: 'read_file' }, 'other'), 2)

    expect(steady(mind, 3, 'shown')).toBe('build')
    expect(steady(mind, 3, null)).toBe('read')
  })

  it('stops everything to ask when the user is needed', () => {
    const mind = createMind(0)
    hear(mind, event('message.start'), 0)
    mind.crew = 3
    expect(steady(mind, 1, ID)).toBe('conduct')
    mind.asking = true
    expect(steady(mind, 1, ID)).toBe('ask')
  })

  it('sulks only if he may', () => {
    expect(answer('mad', true).acts[0]).toBe('mad')
    expect(answer('mad', false).acts[0]).toBe('sorry')
  })

  it('watches typing, sits down after a while, sleeps when the user has gone', () => {
    const mind = createMind(0)
    notice(mind, 'type', 10)

    expect(steady(mind, 11, null)).toBe('watch')
    expect(steady(mind, 20, null)).toBe('idle')
    expect(steady(mind, 90, null)).toBe('perch')
    expect(steady(mind, 11 + AWAY_AFTER, null)).toBe('sleep')
  })

  it('greets after an absence, and hands over what was finished meanwhile', () => {
    const mind = createMind(0)
    expect(notice(mind, 'move', 100)).toBeNull()
    expect(notice(mind, 'move', 1000)?.acts).toEqual(['wake', 'wave'])

    turn(mind, { at: 1500, seconds: 60 })
    expect(notice(mind, 'move', 2000)?.acts).toEqual(['wake', 'deliver'])
    expect(notice(mind, 'move', 2001)).toBeNull()
  })

  it('keeps still while the user types, scrolls or reads the reply, and while anything runs', () => {
    const calm = { hour: 14, random: () => 0.9, wanders: true }
    const mind = createMind(0)

    expect(whim(mind, 60, calm)).not.toBeNull()

    mind.idleAt = 0
    notice(mind, 'scroll', 100)
    expect(isQuietTime(mind, 105)).toBe(true)
    expect(whim(mind, 105, calm)).toBeNull()

    mind.idleAt = 0
    hear(mind, event('message.start'), 130)
    expect(whim(mind, 140, calm)).toBeNull()
  })

  it('gets tired at night, but not every minute, and wanders only if he may', () => {
    const mind = createMind(0)
    const night = { hour: 1, random: () => 0.1, wanders: false }

    expect(whim(mind, 60, night)).toMatchObject({ acts: ['tired', 'coffee'] })
    mind.idleAt = 0
    expect(whim(mind, 120, night)).toEqual({ acts: ['look'] })
    mind.idleAt = 0
    expect(whim(mind, 180, { ...night, wanders: true })).toBe('stroll')
  })
})

describe('voice', () => {
  it('leaves minutes between lines and never repeats one straight away', () => {
    const voice = createVoice(() => 0)
    const first = voice.say('thanks', 0)

    expect(first).toBeTruthy()
    expect(voice.say('thanks', 100)).toBeNull()
    expect(voice.say('thanks', 300)).not.toBe(first)
  })

  it('names a length only when there is one worth naming', () => {
    expect(createVoice(() => 0).say('long', 0, { seconds: 720 })).toBe('12 minutes. Worth it.')
    expect(createVoice(() => 0).say('long', 0, { seconds: 30 })).toBe('Phew.')
  })
})

describe('travel', () => {
  const ROOM = { floor: 1000, left: 40, right: 1700 }

  const run = (travel: ReturnType<typeof createTravel>) => {
    let seconds = 0

    while (!travel.step(1 / 60, ROOM)) {
      seconds += 1 / 60
      expect(Number.isFinite(travel.walker.at.x + travel.walker.at.y) && seconds < 20).toBe(true)
    }

    return seconds
  }

  it.each([
    [{ x: 500, y: 1000 }, true, 'walk'],
    [{ x: 1150, y: 900 }, true, 'leap'],
    [{ x: 200, y: 100 }, true, 'jet'],
    [{ x: 500, y: 1000 }, false, 'jet']
  ] as const)('gets to %j (way clear: %s) by %s and stops exactly there', (to, clear, gait) => {
    const travel = createTravel(() => 150)
    travel.put({ x: 1000, y: 1000 })
    travel.go(to, clear)

    expect(travel.walker.gait).toBe(gait)
    run(travel)
    expect(travel.walker).toMatchObject({ at: to, dir: 0, gait: 'stand' })
  })

  it('bounces off the walls when thrown and comes to rest on the floor', () => {
    const travel = createTravel(() => 150)
    travel.put({ x: 1600, y: 300 })
    travel.throwAt({ x: 2200, y: -900 })
    run(travel)

    expect(travel.walker.at.y).toBe(ROOM.floor)
    expect(travel.walker.at.x).toBeGreaterThanOrEqual(ROOM.left)
    expect(travel.walker.at.x).toBeLessThan(ROOM.right)
  })
})
