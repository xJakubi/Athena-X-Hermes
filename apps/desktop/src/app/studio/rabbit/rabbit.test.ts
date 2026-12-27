import { afterEach, describe, expect, it } from 'vitest'

import { $imageJob } from '@/app/image-studio/images-store'
import { $subagentsBySession } from '@/store/subagents'

import { advance, cornerAt, createMotion, eyesOf, stillFor, TOP_SPEED, twitchOf, windOf } from './motion'
import { $hermesWorks } from './works'

const middle = () => 0.5

function play(motion: ReturnType<typeof createMotion>, seconds: number, works: boolean) {
  for (let at = 0; at < seconds; at += 1 / 60) {
    advance(motion, 1 / 60, works, middle)
  }
}

describe('the rabbit', () => {
  afterEach(() => $subagentsBySession.set({}))

  it('stands still until there is work, then reaches his top speed with lit eyes', () => {
    const motion = createMotion(middle)
    expect([windOf(motion), eyesOf(motion), stillFor(motion, false)]).toEqual([0, 0, 13])

    play(motion, 0.3, true)
    expect(eyesOf(motion)).toBe(1)
    expect(windOf(motion)).toBeLessThan(1)

    play(motion, 4, true)
    expect(motion.speed).toBe(TOP_SPEED)
  })

  it('comes to a full stop after the work, so nothing has to be drawn', () => {
    const motion = createMotion(middle)
    play(motion, 5, true)
    play(motion, 4, false)
    expect([motion.speed, ...motion.gust, eyesOf(motion)]).toEqual([0, 0, 0, 0])
    expect(stillFor(motion, false)).toBeGreaterThan(5)
  })

  it('meets the wind head-on first, then from every corner in turn', () => {
    expect(cornerAt(1)).toEqual([0, 0])
    const corners = [4, 9.5, 15, 20.5].map(at => cornerAt(at).map(Math.sign).join())
    expect(new Set(corners)).toEqual(new Set(['1,-1', '-1,1', '-1,-1', '1,1']))
  })

  it('twitches briefly at rest and never while he races', () => {
    const motion = createMotion(middle)
    let twitching = 0

    for (let at = 0; at < 14; at += 1 / 60) {
      advance(motion, 1 / 60, false, middle)
      twitching += twitchOf(motion) / 60
    }

    expect(twitching).toBeGreaterThan(0.15)
    expect(twitching).toBeLessThan(0.25)
    play(motion, 1, true)
    expect(twitchOf(motion)).toBe(0)
  })

  it('races while a picture is being made', () => {
    $imageJob.set({} as never)
    expect($hermesWorks.get()).toBe(true)
    $imageJob.set(null)
    expect($hermesWorks.get()).toBe(false)
  })

  it('races for agents that go on after the reply', () => {
    expect($hermesWorks.get()).toBe(false)
    $subagentsBySession.set({ chat: [{ id: 'a', status: 'running' }] as never })
    expect($hermesWorks.get()).toBe(true)
  })
})
