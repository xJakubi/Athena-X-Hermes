import { between } from './signs'

/** What the wall is spelling out right now, and since when each letter of it is known. */
export interface Cipher {
  births: number[]
  /** Seconds at which the sentence was first shown whole enough to read. */
  since: number
  text: string
}

export const createCipher = (): Cipher => ({ births: [], since: 0, text: '' })

const READ_S = 0.8
const READ_PER_LETTER_S = 0.014
const APART_S = 0.011

const sentences = (thought: string): string[] =>
  thought
    .trim()
    .split(/(?<=[.!?])\s+|\n+/)
    .filter(Boolean)

/** The same thought is asked about in every frame. */
let cut: { all: readonly string[]; thought: string } = { all: [], thought: '' }

/** A sentence stays until it can have been read; then the newest takes its place, and whatever fell between is skipped. */
export function feedCipher(cipher: Cipher, thought: string, now: number): void {
  if (thought !== cut.thought) {
    cut = { all: sentences(thought), thought }
  }

  const { all } = cut
  const newest = all.at(-1) ?? ''
  // The shown sentence may have grown, or ended while the next one started.
  const grown = cipher.text ? all.findLast(sentence => sentence.startsWith(cipher.text)) : undefined

  if (grown && grown.length > cipher.text.length) {
    spell(cipher, grown, now)

    return
  }

  const read = now - cipher.since > READ_S + cipher.text.length * READ_PER_LETTER_S

  if (newest && newest !== cipher.text && (!cipher.text || read)) {
    cipher.births = []
    cipher.since = now
    spell(cipher, newest, now)
  }
}

function spell(cipher: Cipher, text: string, now: number): void {
  const known = cipher.births.length

  for (let index = known; index < text.length; index += 1) {
    cipher.births.push(now + (index - known) * APART_S + between(0.08, 0.36))
  }

  cipher.text = text
}

export interface CipherLine {
  /** Where the line starts in the sentence. */
  from: number
  text: string
}

/** Lines of at most `width` letters, broken at spaces; a word longer than a line is cut. */
export function wrapCipher(text: string, width: number): CipherLine[] {
  const lines: CipherLine[] = []
  let from = 0

  while (from < text.length && width > 0) {
    let to = Math.min(text.length, from + width)

    if (to < text.length) {
      const space = text.lastIndexOf(' ', to)
      to = space > from ? space : to
    }

    lines.push({ from, text: text.slice(from, to) })
    from = text[to] === ' ' ? to + 1 : to
  }

  return lines
}
