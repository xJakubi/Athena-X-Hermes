import { describe, expect, it } from 'vitest'

import { createCipher, feedCipher, wrapCipher } from './cipher'
import { createTally, scoreFigures, worthShowing } from './score'
import { lettersFrom } from './text-tail'

const html = (markup: string): HTMLElement => {
  const host = document.createElement('div')
  host.innerHTML = markup

  return host
}

const spelled = (host: HTMLElement, from: number) =>
  [...lettersFrom(host, host.textContent!.length, from).entries()]
    .sort(([a], [b]) => a - b)
    .map(([, { char }]) => char)
    .join('')

describe('lettersFrom', () => {
  it('finds the new letters across nodes, without the spaces', () => {
    expect(spelled(html('<p>Hello <b>big</b> world</p>'), 6)).toBe('bigworld')
  })

  it('points into the node each letter stands in', () => {
    const host = html('<p>one</p><p>two</p>')
    const letter = lettersFrom(host, 6, 4).get(4)!

    expect([letter.node.data, letter.offset]).toEqual(['two', 1])
  })

  it('leaves formulas and buttons alone but keeps counting their letters', () => {
    expect(spelled(html('<p>ab<button>Copy</button>cd</p>'), 0)).toBe('abcd')
  })
})

describe('feedCipher', () => {
  it('spells the sentence that is being thought and lets it grow', () => {
    const cipher = createCipher()
    feedCipher(cipher, 'First. The list', 1)
    const known = [...cipher.births]
    feedCipher(cipher, 'First. The list is slow', 1.1)

    expect(cipher.text).toBe('The list is slow')
    expect(cipher.births.slice(0, known.length)).toEqual(known)
    expect(cipher.births).toHaveLength(cipher.text.length)
  })

  it('finishes a sentence and holds it until it can be read', () => {
    const cipher = createCipher()
    feedCipher(cipher, 'The list is sl', 1)
    feedCipher(cipher, 'The list is slow. Why', 1.1)
    expect(cipher.text).toBe('The list is slow.')

    feedCipher(cipher, 'The list is slow. Why is', 1.3)
    expect(cipher.text).toBe('The list is slow.')

    feedCipher(cipher, 'The list is slow. Why is that? Maybe the', 3)
    expect(cipher.text).toBe('Maybe the')
  })

  it('starts again with a new thought', () => {
    const cipher = createCipher()
    feedCipher(cipher, 'Old thought.', 1)
    feedCipher(cipher, 'New one', 9)

    expect(cipher.text).toBe('New one')
    expect(cipher.births).toHaveLength(7)
  })
})

describe('wrapCipher', () => {
  it('breaks at spaces and remembers where each line starts', () => {
    expect(wrapCipher('the list is slow', 9)).toEqual([
      { from: 0, text: 'the list' },
      { from: 9, text: 'is slow' }
    ])
  })

  it('cuts a word that fits on no line', () => {
    expect(wrapCipher('abcdefgh', 3).map(line => line.text)).toEqual(['abc', 'def', 'gh'])
  })
})

describe('the score', () => {
  const quick = { agents: 0, seconds: 3, steps: 0, tokens: 40 }

  it('stays away after a quick answer', () => {
    expect(worthShowing(quick)).toBe(false)
    expect(worthShowing({ ...quick, seconds: 9 })).toBe(true)
    expect(worthShowing({ ...quick, agents: 1 })).toBe(true)
  })

  it('shows only what there was and counts up to it', () => {
    const figures = scoreFigures({ agents: 1, seconds: 84.2, steps: 12, tokens: 0 })

    expect(figures.map(({ at, label }) => `${at(1)} ${label}`)).toEqual(['84 seconds', '1 agent', '12 steps'])
    expect(figures[2]!.at(0.5)).toBe('6')
  })

  it('reads long turns as a clock', () => {
    expect(scoreFigures({ ...quick, seconds: 204 })[0]!.at(1)).toBe('3:24')
    expect(scoreFigures({ ...quick, seconds: 3725 })[0]).toMatchObject({ label: 'hours' })
    expect(scoreFigures({ ...quick, seconds: 3725 })[0]!.at(1)).toBe('1:02:05')
  })
})

describe('the tally of a job', () => {
  const done = (output: number, status = 'complete') => ({ status, usage: { output } })

  it('waits for the agents and then counts the whole job', () => {
    let working = true
    const tally = createTally({ countSince: () => 5, working: () => working })
    tally('message.start', {}, 1000)
    tally('tool.complete', {}, 5000)

    expect(tally('message.complete', done(100), 31_000)).toBeUndefined()

    working = false
    tally('message.start', {}, 60_000)
    tally('tool.complete', {}, 62_000)

    expect(tally('message.complete', done(300), 71_000)).toEqual({ agents: 5, seconds: 70, steps: 2, tokens: 0 })
  })

  it('keeps counting when another agent reports right after', () => {
    const tally = createTally({ countSince: () => 2, working: () => false })
    tally('message.start', {}, 1000)
    tally('tool.complete', {}, 2000)

    expect(tally('message.complete', done(100), 21_000)).toMatchObject({ seconds: 20, steps: 1 })
    expect(tally('message.start', {}, 21_600)).toBeNull()

    tally('tool.complete', {}, 24_000)

    expect(tally('message.complete', done(200), 31_000)).toMatchObject({ seconds: 30, steps: 2 })
    tally('message.start', {}, 50_000)

    expect(tally('message.complete', done(300), 60_000)).toMatchObject({ seconds: 10, steps: 0, tokens: 100 })
  })

  it('remembers agents that have left the list', () => {
    let listed = 5
    const tally = createTally({ countSince: () => listed, working: () => listed > 0 })
    tally('message.start', {}, 1000)
    tally('message.complete', done(100), 30_000)
    listed = 0
    tally('message.start', {}, 45_000)

    expect(tally('message.complete', done(200), 54_000)).toMatchObject({ agents: 5, seconds: 53 })
  })

  it('counts only what this job wrote', () => {
    const tally = createTally({ countSince: () => 0, working: () => false })
    tally('message.start', {}, 0)
    tally('message.start', {}, 1000)
    tally('message.complete', done(100), 20_000)
    tally('message.start', {}, 30_000)

    expect(tally('message.complete', done(340), 45_000)).toMatchObject({ seconds: 15, tokens: 240 })
  })

  it('does not celebrate a job that failed or was stopped', () => {
    const tally = createTally({ countSince: () => 0, working: () => true })
    tally('message.start', {}, 1000)

    expect(tally('message.complete', done(10, 'interrupted'), 60_000)).toBeUndefined()
  })
})
