import { describe, expect, it } from 'vitest'

import { copilotLimit, leftText, planLimits, resetWords, untilReset, usedText } from './plan-limits'

const now = Date.parse('2026-12-26T02:00:00Z')

const limit = (label: string, used_percent: number, scope: 'account' | 'model' = 'account') => ({
  label,
  resets_at: '2026-12-27T17:00:00Z',
  scope,
  used_percent
})

describe('plan limits', () => {
  it('names the weekly cap and the model family', () => {
    const limits = planLimits([limit('Current week', 16), limit('Fable week', 0, 'model')], now)

    expect(limits.map(({ label, leftText, state, used }) => [label, leftText, used, state])).toEqual([
      ['Claude', '84%', '16%', 'ok'],
      ['Fable', '100%', '0%', 'ok']
    ])
    expect(limits[0]!.level).toBeCloseTo(0.16)
    expect(limits[0]!.left).toBeCloseTo(0.84)
    expect(limits[0]!.words).toMatch(/^84% left\. 16% used\. Resets .+ at \d\d:\d\d$/)
    expect(limits[0]!.resets).toContain('in 1 d 15 h')
  })

  it('says how far the Copilot month is', () => {
    const plan = {
      as_of: 0,
      goes_on: true,
      included: 1_000_000,
      resets_at: '2027-01-01T00:00:00Z',
      stale: false,
      unit: 'credits',
      used: 67_000,
      used_percent: 6.7
    }

    expect(copilotLimit(plan, now)).toMatchObject({
      detail: '67,000 of 1,000,000 credits, this month',
      leftText: '93%',
      scope: 'copilot',
      used: '7%'
    })
    expect(copilotLimit({ ...plan, used_percent: 105 }, now)).toMatchObject({
      left: 0,
      leftText: '0%',
      level: 1,
      state: 'critical',
      used: '105%'
    })
    expect(copilotLimit(plan, Date.parse('2027-01-02T00:00:00Z'))).toMatchObject({ left: 1, level: 0, used: '0%' })
  })

  it('warns where Anthropic does', () => {
    expect([74, 75, 90].map(used => planLimits([limit('Current week', used)], now)[0]!.state)).toEqual([
      'ok',
      'warning',
      'critical'
    ])
  })

  it('is empty again once the week has started over', () => {
    const [week] = planLimits([limit('Current week', 97)], Date.parse('2026-12-27T17:00:01Z'))

    expect(week).toMatchObject({ left: 1, level: 0, resets: '', state: 'ok', used: '0%', words: '100% left. 0% used' })
  })

  it('never rounds a started limit to 0 or an unspent one to 100', () => {
    expect([0, 0.4, 1, 99.7, 100, 104].map(usedText)).toEqual(['0%', '<1%', '1%', '99%', '100%', '100%'])
  })

  it('says what is left so that it adds up with what was used', () => {
    expect([0, 0.4, 1, 16.5, 99, 99.7, 100, 104].map(leftText)).toEqual([
      '100%',
      '99%',
      '99%',
      '83%',
      '1%',
      '<1%',
      '0%',
      '0%'
    ])

    for (let percent = 1; percent <= 99; percent += 0.5) {
      expect(parseInt(leftText(percent)) + parseInt(usedText(percent))).toBe(100)
    }
  })

  it('names the reset the way one would say it', () => {
    const today = new Date(2026, 11, 26, 9, 30).getTime()
    const at = (day: number, hour: number) => resetWords(new Date(2026, 11, day, hour).getTime(), today)

    expect([at(26, 17), at(27, 17), at(29, 8), at(37, 0), at(26, 9)]).toEqual([
      'Resets today at 17:00',
      'Resets tomorrow at 17:00',
      'Resets on Tuesday at 08:00',
      'Resets on 6 January',
      ''
    ])
    expect(resetWords(NaN, today)).toBe('')
  })

  it('counts down in the largest two units', () => {
    expect([39 * 60, 61, 40].map(minutes => untilReset(now + minutes * 60_000, now))).toEqual([
      'in 1 d 15 h',
      'in 1 h 1 min',
      'in 40 min'
    ])
  })
})
