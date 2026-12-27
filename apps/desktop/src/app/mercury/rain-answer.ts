import { signPen } from './sign-sheet'
import { between, rainSign } from './signs'
import { lettersFrom } from './text-tail'

/**
 * An answer that arrives the way signs fall in the film: a column of light drops onto each place, flickers there and
 * locks into the real letter.
 *
 * The answer's own text is never touched. A letter that is still falling is made transparent through a CSS highlight and
 * drawn on a canvas instead, so selecting, copying, screen readers and React all see the finished text at once.
 */

const HIGHLIGHT = 'answer-fresh'
/** More than this at once is a page being loaded, not a line being written. */
const MOST = 180
/** All letters of one delivery are on their way within this time, so a fast model is never held up. */
const SPREAD_S = 0.26
const ROW_PX = 15
const JUST_BEGUN = 40
const LIGHT = '110, 168, 255'
const COOL_S = 0.55

/** A place on the canvas. */
interface Box {
  height: number
  width: number
  x: number
  y: number
}

interface Drop {
  born: number
  box: Box | null
  char: string
  /** Signs above the letter that fall with it; 0 for a letter that only flickers. */
  column: string[]
  fall: number
  index: number
  lock: number
  node: Text
  offset: number
  range: StaticRange
  sign: string
  turned: number
}

function highlight(): Highlight {
  const found = CSS.highlights.get(HIGHLIGHT) ?? new Highlight()
  CSS.highlights.set(HIGHLIGHT, found)

  return found
}

const place = (node: Text, offset: number) =>
  new StaticRange({ endContainer: node, endOffset: offset + 1, startContainer: node, startOffset: offset })

export function rainAnswer(answer: HTMLElement, canvas: HTMLCanvasElement): () => void {
  const fresh = highlight()
  const context = canvas.getContext('2d')
  const ruler = document.createRange()
  let drops: Drop[] = []
  const found = answer.textContent?.length ?? 0
  // An answer that has only just begun falls from its first word; one that was opened half written does not start over.
  let length = found > JUST_BEGUN ? found : 0
  let handle = 0
  let ratio = 1
  let shown = true
  /** The text changed or the page moved it, so every place is measured again; otherwise nothing is. */
  let stale = true
  let end: Box | null = null

  if (!context) {
    return () => undefined
  }

  /** React may have swapped the text nodes, so every falling letter is looked up again by its place in the text. */
  const reseat = (letters: ReturnType<typeof lettersFrom>) => {
    drops = drops.filter(drop => {
      const letter = letters.get(drop.index)
      fresh.delete(drop.range)

      if (!letter || letter.char !== drop.char) {
        return false
      }

      drop.node = letter.node
      drop.offset = letter.offset
      drop.range = place(letter.node, letter.offset)

      if (performance.now() / 1000 < drop.born + drop.lock) {
        fresh.add(drop.range)
      }

      return true
    })
  }

  const grow = () => {
    const now = performance.now() / 1000
    const next = answer.textContent?.length ?? 0
    // Markdown can take signs back ("**bold" becomes "bold"), so what is new is counted, not compared.
    const from = Math.max(Math.min(length, next), next - MOST)
    const letters = lettersFrom(answer, next, Math.min(from, drops[0]?.index ?? from))

    length = next
    stale = true
    reseat(letters)

    const apart = SPREAD_S / Math.max(1, next - from)

    for (let index = from; index < next; index += 1) {
      const letter = letters.get(index)

      if (letter) {
        const rows = Math.random() < 0.42 ? Math.round(between(3, 9)) : 0
        const range = place(letter.node, letter.offset)
        const fall = rows ? 0.07 + rows * 0.024 : 0

        fresh.add(range)
        drops.push({
          ...letter,
          born: now + (index - from) * apart,
          box: null,
          column: Array.from({ length: rows }, rainSign),
          fall,
          index,
          lock: fall + between(0.1, 0.24),
          range,
          sign: rainSign(),
          turned: 0
        })
      }
    }

    for (const old of drops.splice(0, Math.max(0, drops.length - MOST))) {
      fresh.delete(old.range)
    }
  }

  const boxOf = (node: Text, offset: number, origin: DOMRect): Box | null => {
    if (!node.isConnected || offset >= node.length) {
      return null
    }

    ruler.setStart(node, offset)
    ruler.setEnd(node, offset + 1)
    const { height, left, top, width } = ruler.getBoundingClientRect()

    return width ? { height, width, x: left - origin.left, y: top - origin.top } : null
  }

  /** The canvas covers the last lines, where the answer grows, however long the answer is. */
  const measure = () => {
    ratio = Math.min(2, window.devicePixelRatio || 1)
    const tall = canvas.clientHeight
    const top = `${Math.round(answer.clientHeight - tall + 28)}px`
    const width = Math.round(canvas.clientWidth * ratio)
    const height = Math.round(tall * ratio)

    if (canvas.style.top !== top) {
      canvas.style.top = top
    }

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }

    const origin = canvas.getBoundingClientRect()
    const last = document.createTreeWalker(answer, NodeFilter.SHOW_TEXT).lastChild() as null | Text

    for (const drop of drops) {
      drop.box = boxOf(drop.node, drop.offset, origin)
    }

    end = last?.length ? boxOf(last, last.length - 1, origin) : null
    stale = false
  }

  const draw = (
    drop: Drop,
    box: Box,
    age: number,
    pens: Record<'dim' | 'glow' | 'head', ReturnType<typeof signPen>>
  ) => {
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2

    if (y < -20 || y > canvas.height / ratio + 20) {
      return
    }

    if (age >= drop.lock) {
      // The real letter is back; the light it landed with goes out over it.
      const left = 1 - (age - drop.lock) / COOL_S
      context.globalAlpha = 0.34 * left ** 2
      context.fillRect(box.x, box.y + 1, box.width, box.height - 2)

      return
    }

    const landed = age >= drop.fall
    const rows = drop.column.length
    const head = landed ? rows : Math.floor((age / drop.fall) * rows)
    // Once landed, the column above burns out from the top.
    const burn = landed ? 1 - (age - drop.fall) / (drop.lock - drop.fall) : 1

    for (let row = Math.max(0, head - 5); row <= Math.min(head, rows - 1); row += 1) {
      const behind = head - row
      const at = y - (rows - row) * ROW_PX

      if (behind === 0 && !landed) {
        pens.head(drop.column[row]!, x, at, 0.95)
      } else {
        pens.dim(drop.column[row]!, x, at, 0.5 * (1 - behind / 6) * burn)
      }
    }

    if (landed || !rows) {
      pens.glow(drop.sign, x, y, 1)
    }
  }

  const frame = () => {
    const now = performance.now() / 1000

    if (stale) {
      measure()
    }

    if (shown) {
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.globalAlpha = 1
      context.clearRect(0, 0, canvas.width / ratio, canvas.height / ratio)
      context.fillStyle = `rgb(${LIGHT})`

      const pens = {
        dim: signPen(context, ratio, `rgb(${LIGHT})`),
        glow: signPen(context, ratio, 'rgba(214, 231, 255, 0.95)', `rgba(${LIGHT}, 0.9)`),
        head: signPen(context, ratio, 'rgb(236, 244, 255)')
      }

      for (const drop of drops) {
        const age = now - drop.born

        if (now - drop.turned > 0.045) {
          drop.turned = now
          drop.sign = rainSign()

          if (drop.column.length) {
            drop.column[Math.floor(Math.random() * drop.column.length)] = rainSign()
          }
        }

        if (drop.box && age >= 0) {
          draw(drop, drop.box, age, pens)
        }
      }

      // Where the next letter will land: a block of light, steady while text comes in, blinking while it waits.
      if (end) {
        context.globalAlpha = drops.length > 0 || Math.sin(now * 6) > -0.2 ? 0.9 : 0.2
        context.fillRect(end.x + end.width + 3, end.y + 2, 7, end.height - 4)
      }
    }

    drops = drops.filter(drop => {
      const age = now - drop.born

      if (age >= drop.lock) {
        fresh.delete(drop.range)
      }

      return age < drop.lock + COOL_S
    })
    handle = requestAnimationFrame(frame)
  }

  // Runs before the browser paints, so a new letter is never seen plain first.
  const watch = new MutationObserver(grow)
  watch.observe(answer, { characterData: true, childList: true, subtree: true })
  // Code that gets its colors or a picture that loads moves the text without changing it.
  const sizes = new ResizeObserver(() => {
    stale = true
  })
  const sight = new IntersectionObserver(([change]) => {
    shown = change?.isIntersecting ?? true
  })
  sizes.observe(answer)
  sight.observe(canvas)
  // What the stylesheet makes transparent; only here, so no other text on the page is asked.
  answer.dataset.rains = ''
  grow()
  handle = requestAnimationFrame(frame)

  return () => {
    watch.disconnect()
    sizes.disconnect()
    sight.disconnect()
    delete answer.dataset.rains
    cancelAnimationFrame(handle)
    drops.forEach(drop => fresh.delete(drop.range))
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, canvas.width, canvas.height)
  }
}
