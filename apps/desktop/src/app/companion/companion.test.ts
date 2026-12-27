import { describe, expect, it } from 'vitest'

import { MOVES } from './moves'
import { createPerformer, type MoveName } from './performer'
import { KINDS, REST } from './rig'
import { solve } from './robot-renderer'
import { readTone } from './tone'

const LOOK = { x: 0, y: 0 }

describe('tone', () => {
  it.each([
    ['WHY IS THIS STILL BROKEN???', 'mad'],
    ['you broke it again, this is useless', 'mad'],
    ['it still doesn’t work, that’s not what I asked', 'mad'],
    ['thank you, great job!', 'thanks'],
    ['ok perfect, let’s start then.', 'cheer'],
    ['haha that looks amazing', 'cheer'],
    ['need this asap', 'hurry'],
    ['I’m exhausted, good night', 'weary'],
    ['is it possible to change the UI of this app?', 'question'],
    ['add a clock to the status bar', 'plain'],
    ['', 'plain']
  ])('reads %j as %s', (message, tone) => {
    expect(readTone(message)).toBe(tone)
  })

  it('does not take a calm brief that mentions moods for anger', () => {
    const brief =
      'the app sometimes feels "lonely" in the top right or something idk, can we add a "cute" robot pet that ' +
      'works when working, reacts to how I send messages, EG: mad, happy working, tired etc, it must be well thought ' +
      'out to avoid it being annoying but rather cool and make the app less lonely'

    expect(['big', 'cheer', 'plain']).toContain(readTone(brief))
  })

  it('ignores what is quoted, linked or code', () => {
    expect(readTone('rename `WTF_USELESS` in "this is stupid garbage"')).toBe('plain')
  })

  it('hears that not working is not praise', () => {
    expect(readTone('not great, it’s not working')).toBe('mad')
  })
})

describe('performer', () => {
  it('keeps every move finite and near him, in every shell, however it is broken into', () => {
    for (const kind of KINDS) {
      const performer = createPerformer(
        () => kind,
        () => 0.5
      )

      for (const move of Object.keys(MOVES) as MoveName[]) {
        performer.play(move)

        // Cut off half way: the springs must carry any pose into any other.
        for (let frame = 0; frame < 75; frame += 1) {
          performer.step(1 / 60, LOOK)

          for (const [key, value] of Object.entries(performer.rig.at)) {
            expect(Number.isFinite(value) && Math.abs(value) < 7, `${kind} ${move} ${key}=${value}`).toBe(true)
          }

          expect(solve(performer.rig.at, kind, performer.rig).arm.every(Number.isFinite)).toBe(true)
        }
      }
    }
  })

  it('comes back to rest after a somersault without unwinding it', () => {
    const performer = createPerformer(
      () => 'messenger',
      () => 0.5
    )
    let lowest = 0

    performer.play('flip')

    while (!performer.step(1 / 60, LOOK)) {
      lowest = Math.min(lowest, performer.rig.at.flip)
    }

    performer.play('idle')

    for (let frame = 0; frame < 30; frame += 1) {
      performer.step(1 / 60, LOOK)
      expect(Math.abs(performer.rig.at.flip)).toBeLessThan(0.5)
    }

    expect(lowest).toBeLessThan(-5.5)
  })

  it('swaps tools only once the first is out of the hand', () => {
    const performer = createPerformer(
      () => 'bit',
      () => 0.5
    )
    const run = (seconds: number) => {
      for (let frame = 0; frame < seconds * 60; frame += 1) {
        performer.step(1 / 60, LOOK)
      }
    }

    performer.play('build')
    run(1)
    expect([performer.rig.prop, performer.rig.at.hat > 0.8]).toEqual(['wrench', true])

    performer.play('read')
    performer.step(1 / 60, LOOK)
    expect(performer.rig.prop).toBe('wrench')
    run(1)
    expect(performer.rig.prop).toBe('book')
    expect(performer.rig.at.hat).toBeCloseTo(REST.hat, 1)
  })
})
