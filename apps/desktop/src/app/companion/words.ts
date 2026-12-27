/**
 * What he says, which is seldom. Most of what happens passes without a word, never two lines close together,
 * and not the same line twice in a row.
 */
export type Occasion =
  | 'ask'
  | 'back'
  | 'big'
  | 'dizzy'
  | 'fail'
  | 'hurry'
  | 'late'
  | 'long'
  | 'mad'
  | 'thanks'
  | 'weary'

interface Lines {
  /** How often he says anything at all here, 0 to 1. */
  chance: number
  /** Seconds since his last line, whatever it was. */
  gap: number
  lines: readonly string[]
}

const RARELY = 240

const WORDS: Record<Occasion, Lines> = {
  ask: { chance: 0.7, gap: 60, lines: ['Psst. Your turn.', 'Need you for a second.', 'One question.'] },
  back: { chance: 0.8, gap: RARELY, lines: ['There you are.', 'Oh, hi again.', 'I kept your seat warm.'] },
  big: { chance: 0.5, gap: RARELY, lines: ['That is a lot of words.', 'Hat on.'] },
  dizzy: { chance: 0.7, gap: 45, lines: ['Not cool.', 'I saw my life in 60 fps.', 'Again? No.'] },
  fail: { chance: 0.5, gap: RARELY, lines: ['That was not me.', 'Ouch.', 'Hm. Not like that.'] },
  hurry: { chance: 0.4, gap: RARELY, lines: ['Running.', 'Fast mode.'] },
  late: { chance: 1, gap: RARELY, lines: ['{clock}. Just saying.', 'One more, then bed?', 'Coffee number who knows.'] },
  long: { chance: 0.8, gap: RARELY, lines: ['{minutes}. Worth it.', 'Phew.', '{minutes}. I need a nap.'] },
  mad: { chance: 0.9, gap: 60, lines: ['Hey. Rude.', 'Okay, okay.', 'I heard that.', 'Loud and clear.'] },
  thanks: { chance: 0.5, gap: RARELY, lines: ['Anytime.', 'Aw.', 'Go on.'] },
  weary: { chance: 1, gap: RARELY, lines: ['Same.', 'Coffee? I am having one.'] }
}

export interface Voice {
  say: (occasion: Occasion, now: number, about?: { clock?: string; seconds?: number }) => null | string
}

export function createVoice(random: () => number = Math.random): Voice {
  const last = new Map<Occasion, string>()
  let spokeAt = Number.NEGATIVE_INFINITY

  return {
    say: (occasion, now, about = {}) => {
      const { chance, gap, lines } = WORDS[occasion]

      if (now - spokeAt < gap || random() > chance) {
        return null
      }

      const minutes = Math.round((about.seconds ?? 0) / 60)

      const fitting = lines.filter(
        line =>
          line !== last.get(occasion) &&
          (!line.includes('{minutes}') || minutes >= 2) &&
          (!line.includes('{clock}') || about.clock)
      )

      const line = fitting[Math.floor(random() * fitting.length)]

      if (!line) {
        return null
      }

      last.set(occasion, line)
      spokeAt = now

      return line.replace('{minutes}', `${minutes} minutes`).replace('{clock}', about.clock ?? '')
    }
  }
}
