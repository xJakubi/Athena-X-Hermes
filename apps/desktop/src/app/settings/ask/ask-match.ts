import { type Saying, type Wish, WISHES } from './ask-wishes'
import {
  FILLER,
  isFiller,
  type Meaning,
  meaningOf,
  NEGATIONS,
  type Push,
  QUESTIONS,
  singular,
  TABLE_WORDS,
  TOO,
  toWords,
  weightOf
} from './ask-words'

/**
 * Finds the settings a sentence is about, and which way it wants them changed. Everything happens here, without a
 * model: words become concepts, typos are forgiven, and each setting is judged by how much of the sentence it explains.
 */

export interface AskEntry {
  hint?: string
  id: string
  name: string
  page: string
  words?: readonly string[]
}

export interface AskMatch {
  goal: null | string
  id: string
  push: null | Push
  score: number
}

export const MAX_ANSWERS = 3

/** Less of the sentence explained than this, and the setting is not what was meant. */
const ENOUGH = 0.5
/** A weaker match is only worth showing when the best one is not much better. */
const NEAR_BEST = 0.62
/** A sentence that says what to do, or asks something, means one setting; a bare word may be a look around. */
const NEAR_BEST_WISH = 0.8
/** A word nobody knows still counts, or "a poem about chats" would be about chats. */
const UNKNOWN_WEIGHT = 0.8

interface Slot {
  /** Concept to how sure we are that it was meant. */
  options: ReadonlyMap<string, number>
  weight: number
}

interface Sentence {
  push: null | Push
  /** "Which model do I use" wants one answer. */
  question: boolean
  slots: readonly Slot[]
  too: boolean
}

interface Phrase {
  concepts: readonly string[]
  saying: Saying
  total: number
}

interface Item {
  bag: ReadonlyMap<string, number>
  entry: AskEntry
  nameTotal: number
  names: readonly string[]
  phrases: readonly Phrase[]
  /** Place among equals: the wishes in their written order, then everything else. */
  rank: number
  wish?: Wish
}

export interface AskIndex {
  items: readonly Item[]
  vocabulary: ReadonlySet<string>
}

const FIELD = { hint: 0.45, name: 1, page: 0.45, words: 0.85 } as const

const conceptsIn = (text: string): string[] =>
  toWords(text)
    .filter(word => !isFiller(word))
    .flatMap(word => meaningOf(word).means)

function phraseOf(saying: Saying | string): Phrase {
  const said = typeof saying === 'string' ? { text: saying } : saying
  const concepts = [...new Set(conceptsIn(said.text))]

  return { concepts, saying: said, total: concepts.reduce((sum, concept) => sum + weightOf(concept), 0) }
}

const PHRASES = new Map(
  WISHES.map((wish, order) => [wish.id, { order, phrases: wish.says.map(phraseOf), wish }] as const)
)

export const wishFor = (id: string): undefined | Wish => PHRASES.get(id)?.wish

export function buildAskIndex(entries: readonly AskEntry[]): AskIndex {
  const vocabulary = new Set(TABLE_WORDS)

  for (const wish of WISHES) {
    for (const saying of wish.says) {
      toWords(typeof saying === 'string' ? saying : saying.text).forEach(word => vocabulary.add(word))
    }

    Object.keys(wish.goals ?? {}).forEach(word => vocabulary.add(word))
  }

  const items = entries.map((entry, order): Item => {
    const bag = new Map<string, number>()

    const add = (text: string, field: number) => {
      for (const word of toWords(text)) {
        if (isFiller(word)) {
          continue
        }

        // Descriptions are full of everyday words; they may support a match but must not teach new ones.
        if (field >= FIELD.words) {
          vocabulary.add(word)
        }

        for (const concept of meaningOf(word).means) {
          bag.set(concept, Math.max(bag.get(concept) ?? 0, field))
        }
      }
    }

    add(entry.name, FIELD.name)
    entry.words?.forEach(words => add(words, FIELD.words))
    add(entry.page, FIELD.page)
    add(entry.hint ?? '', FIELD.hint)

    const names = [...new Set(conceptsIn(entry.name))]
    const known = PHRASES.get(entry.id)

    return {
      bag,
      entry,
      nameTotal: names.reduce((sum, concept) => sum + weightOf(concept), 0),
      names,
      phrases: known?.phrases ?? [],
      rank: known?.order ?? WISHES.length + order,
      wish: known?.wish
    }
  })

  return { items, vocabulary }
}

/** Steps between two words, a swapped pair of letters being one; `limit + 1` once it is clear there are more. */
export function typosBetween(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) {
    return limit + 1
  }

  let before: number[] = []
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)

  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]

    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1]
      let cost = Math.min(row[j - 1]! + (same ? 0 : 1), row[j]! + 1, next[j - 1]! + 1)

      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, before[j - 2]! + 1)
      }

      next.push(cost)
    }

    if (Math.min(...next) > limit) {
      return limit + 1
    }

    before = row
    row = next
  }

  return row[b.length]!
}

interface Guess {
  /** The words start with it, instead of being misspelled as it. */
  begun: boolean
  sure: number
  words: readonly string[]
}

/** The known words a misspelled or unfinished one may stand for. */
function guess(word: string, last: boolean, vocabulary: ReadonlySet<string>): Guess | null {
  // The word being typed: "notif" is already enough. Short beginnings of filler words ("th" for "the") say nothing yet.
  if (last && word.length >= 2 && (word.length >= 4 || ![...FILLER].some(filler => filler.startsWith(word)))) {
    const begun = [...vocabulary].filter(known => known.startsWith(word))

    if (begun.length) {
      return { begun: true, sure: word.length >= 4 ? 0.9 : 0.75, words: begun }
    }
  }

  if (word.length < 4 || /\d/.test(word)) {
    return null
  }

  const limit = word.length >= 8 ? 2 : 1
  let best = limit + 1
  let words: string[] = []

  for (const known of [...vocabulary, ...FILLER]) {
    // Four letters are too few to tell "shop" from "stop": a guess there must not decide the direction.
    if (known.length < 4 || (word.length === 4 && meaningOf(known).push)) {
      continue
    }

    const typos = typosBetween(word, known, limit)

    if (typos < best) {
      best = typos
      words = [known]
    } else if (typos === best && typos <= limit) {
      words.push(known)
    }
  }

  return words.length ? { begun: false, sure: best === 1 ? 0.85 : 0.7, words } : null
}

/** Which way the whole sentence points, from its direction words. */
function directionOf(heard: readonly { push: Push; word: string }[], too: boolean): null | Push {
  const negated = heard.some(({ word }) => NEGATIONS.has(word))
  // In "no more sounds" the "more" belongs to the "no".
  const sized = heard.find(
    ({ push, word }) => (push === 'more' || push === 'less') && !(negated && (word === 'more' || word === 'mehr'))
  )

  if (sized) {
    const turned = heard.filter(({ word }) => NEGATIONS.has(word)).length + (too ? 1 : 0)

    return turned % 2 ? (sized.push === 'more' ? 'less' : 'more') : sized.push
  }

  const offs = heard.filter(({ push }) => push === 'off').length

  // "Stop hiding it" is two offs, and means on.
  if (offs) {
    return offs % 2 ? 'off' : 'on'
  }

  return too ? 'less' : heard.some(({ push }) => push === 'on') ? 'on' : null
}

const GERMAN_ENDS: Readonly<Record<string, Push>> = { ab: 'off', an: 'on', ein: 'on' }

export function understand(query: string, vocabulary: ReadonlySet<string>): Sentence {
  const words = toWords(query)
  // The word is finished once something follows it.
  const typing = /[\p{L}\p{N}]$/u.test(query)
  const heard: { push: Push; word: string }[] = []
  const slots: Slot[] = []
  let too = false

  const hear = ({ means, push }: Meaning, word: string, sure: number) => {
    if (push) {
      heard.push({ push, word })
    }

    means.forEach(concept => slots.push({ options: new Map([[concept, sure]]), weight: weightOf(concept) }))
  }

  words.forEach((word, index) => {
    const last = index === words.length - 1

    if (TOO.has(word) && !last) {
      too = true
    }

    if (last && index > 0 && Object.hasOwn(GERMAN_ENDS, word)) {
      heard.push({ push: GERMAN_ENDS[word]!, word })

      return
    }

    if (isFiller(word) || /^\d+$/.test(word)) {
      return
    }

    if (vocabulary.has(word) || vocabulary.has(singular(word))) {
      hear(meaningOf(word), word, 1)

      return
    }

    const found = guess(word, last && typing, vocabulary)

    if (!found) {
      // The first letters of a word still being typed are not a word nobody knows.
      if (last && typing && word.length < 3) {
        return
      }

      slots.push({ options: new Map(), weight: UNKNOWN_WEIGHT })

      return
    }

    // A slip in a filler word ("wich") is far more common than one that turns a setting's name into it.
    if (!found.begun && found.words.some(isFiller)) {
      return
    }

    const real = found.words.filter(known => !isFiller(known))

    if (real.length === 1) {
      hear(meaningOf(real[0]!), real[0]!, found.sure)

      return
    }

    const meanings = real.map(meaningOf)
    const options = new Map(meanings.flatMap(({ means }) => means).map(concept => [concept, found.sure] as const))
    const push = meanings[0]!.push

    if (push && word.length >= 4 && meanings.every(meaning => meaning.push === push)) {
      heard.push({ push, word: real[0]! })
    }

    if (options.size) {
      slots.push({ options, weight: Math.max(...[...options.keys()].map(weightOf)) })
    }
  })

  // One word like "about" is a name after all when it is all there is.
  if (!slots.length && !heard.length && words.length === 1 && vocabulary.has(words[0]!)) {
    hear(meaningOf(words[0]!), words[0]!, 1)
  }

  return { push: directionOf(heard, too), question: words.length > 1 && QUESTIONS.has(words[0]!), slots, too }
}

const FLIPPED: Readonly<Record<Push, Push>> = { less: 'more', more: 'less', off: 'on', on: 'off' }

/** How much of a name or phrase the sentence says, by weight. */
const saidOf = (concepts: readonly string[], slots: readonly Slot[]): number =>
  concepts.reduce(
    (sum, concept) => sum + weightOf(concept) * Math.max(0, ...slots.map(({ options }) => options.get(concept) ?? 0)),
    0
  )

function judgePhrase({ slots }: Sentence, phrase: Phrase, wish: Wish): number {
  const total = slots.reduce((sum, slot) => sum + slot.weight, 0)
  let explained = 0
  let named = false

  for (const { options, weight } of slots) {
    let best = 0

    for (const [concept, sure] of options) {
      if (phrase.concepts.includes(concept)) {
        named ||= weightOf(concept) === 1
        best = Math.max(best, sure)
      } else if (wish.goals && Object.hasOwn(wish.goals, concept)) {
        best = Math.max(best, sure)
      }
    }

    explained += weight * best
  }

  const said = saidOf(phrase.concepts, slots)

  // "Everything" alone does not mean every setting that has a wish with "everything" in it.
  if (!named && said < phrase.total * 0.9) {
    return 0
  }

  return (explained / total) * (0.35 + 0.65 * (said / phrase.total))
}

/** By the setting's own name, search words and description, for everything without wishes of its own. */
function judgeBag({ slots }: Sentence, { bag, names, nameTotal }: Item): number {
  const total = slots.reduce((sum, slot) => sum + slot.weight, 0)
  let explained = 0
  let strong = false

  for (const { options, weight } of slots) {
    let best = 0

    for (const [concept, sure] of options) {
      const field = bag.get(concept) ?? 0

      strong ||= field >= FIELD.words && weightOf(concept) === 1
      best = Math.max(best, field * sure)
    }

    explained += weight * best
  }

  const said = saidOf(names, slots)

  // Vague words only name a setting when they are its whole name.
  if (!strong && (!nameTotal || said < nameTotal * 0.9)) {
    return 0
  }

  return (explained / total) * (0.62 + 0.3 * (nameTotal ? said / nameTotal : 0))
}

function goalOf({ slots, too }: Sentence, wish: Wish | undefined, saying: Saying | undefined): null | string {
  const named = slots
    .flatMap(({ options }) => [...options.keys()])
    .find(concept => Boolean(wish?.goals && Object.hasOwn(wish.goals, concept) && wish.goals[concept]))

  const goal = named ? wish!.goals![named]! : saying?.goal

  if (!goal) {
    return null
  }

  return too ? (wish?.opposite?.[goal] ?? null) : goal
}

/** Whether the sentence names anything yet: "make the" does not, so silence is no failure. */
export const namesSomething = (index: AskIndex, query: string): boolean =>
  understand(query, index.vocabulary).slots.length > 0

/** The best settings for a sentence, best first, at most three; none when nothing fits well. */
export function askSettings(index: AskIndex, query: string): AskMatch[] {
  const sentence = understand(query, index.vocabulary)

  if (!sentence.slots.length) {
    return []
  }

  const judged = index.items.map(item => {
    let score = judgeBag(sentence, item)
    let saying: Saying | undefined

    for (const phrase of item.phrases) {
      const value = judgePhrase(sentence, phrase, item.wish!)

      if (value > score) {
        score = value
        saying = phrase.saying
      }
    }

    return { item, saying, score }
  })

  judged.sort((a, b) => b.score - a.score || a.item.rank - b.item.rank)

  const near = judged.length ? judged[0]!.score * (sentence.push || sentence.question ? NEAR_BEST_WISH : NEAR_BEST) : 0
  const seen = new Set<string>()
  const answers: AskMatch[] = []

  for (const { item, saying, score } of judged) {
    if (score < ENOUGH || score < near || answers.length === MAX_ANSWERS) {
      break
    }

    const name = `${item.entry.page}\u0000${item.entry.name}`

    if (seen.has(name)) {
      continue
    }

    seen.add(name)
    answers.push({
      goal: goalOf(sentence, item.wish, saying),
      id: item.entry.id,
      push: sentence.push ? (saying?.flip ? FLIPPED[sentence.push] : sentence.push) : (saying?.push ?? null),
      score
    })
  }

  return answers
}
