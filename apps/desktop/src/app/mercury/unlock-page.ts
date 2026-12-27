import { glyph } from '@/app/live-stage/decoded'

/**
 * Draws a page's words as signs that lock from the left, over the real ones. The page itself is not touched: its text is
 * made transparent through a CSS highlight until each word is done, so React and screen readers never notice.
 */

const HIGHLIGHT = 'page-fresh'
const MOST_LINES = 150
const SPREAD_S = 0.26
const LINE_S = 0.38
/** Words that come later than this belong to something else that changed. */
const ARRIVES_S = 0.8
const RAW_LETTERS = 6
const SKIP = 'input, textarea, [contenteditable], [aria-hidden="true"], .sr-only, .katex, canvas'

interface Line {
  /** Seconds on the page's clock at which it starts to lock. */
  begins: number
  color: string
  font: string
  node: Text
  range: Range
  spacing: string
  text: string
}

/** The lines in view that have not been taken yet. `now` is when they start. */
function takeLines(page: HTMLElement, taken: WeakSet<Text>, room: number, now: number): Line[] {
  const view = page.getBoundingClientRect()
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT)
  const lines: Line[] = []

  while (lines.length < room && walker.nextNode()) {
    const node = walker.currentNode as Text
    const parent = node.parentElement

    if (!parent || taken.has(node) || !node.data.trim() || parent.closest(SKIP)) {
      continue
    }

    const range = document.createRange()
    range.selectNodeContents(node)
    const boxes = range.getClientRects()
    const box = boxes[0]

    // Only whole lines in view: a wrapped paragraph would have to be set again letter by letter.
    if (boxes.length !== 1 || !box?.width || box.bottom < view.top || box.top > window.innerHeight) {
      continue
    }

    const style = getComputedStyle(parent)
    const shown = style.textTransform === 'uppercase' ? node.data.toUpperCase() : node.data

    taken.add(node)
    lines.push({
      begins: now + (Math.max(0, box.top - view.top) / Math.max(1, window.innerHeight)) * SPREAD_S,
      color: style.color,
      font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
      node,
      range,
      spacing: style.letterSpacing === 'normal' ? '0px' : style.letterSpacing,
      text: shown.replace(/\s+/g, ' ')
    })
  }

  return lines
}

export function unlockPage(page: HTMLElement): () => void {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')

  if (!context || typeof Highlight === 'undefined') {
    return () => undefined
  }

  const fresh = new Highlight()
  const taken = new WeakSet<Text>()
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const began = performance.now() / 1000
  let lines: Line[] = []
  let room = MOST_LINES
  let handle = 0

  const take = () => {
    const found = takeLines(page, taken, room, performance.now() / 1000)

    room -= found.length
    lines.push(...found)
    found.forEach(line => fresh.add(line.range))
  }

  // A page's heading is there first and its content a moment later: words that arrive join in before they are painted.
  const watch = new MutationObserver(take)

  const stop = () => {
    watch.disconnect()
    cancelAnimationFrame(handle)
    canvas.remove()

    // Another page may have started its own by now.
    if (CSS.highlights.get(HIGHLIGHT) === fresh) {
      CSS.highlights.delete(HIGHLIGHT)
    }
  }

  const frame = () => {
    const now = performance.now() / 1000

    if (now - began > ARRIVES_S) {
      watch.disconnect()

      if (!lines.length) {
        stop()

        return
      }
    }

    // All places are read before anything is drawn, so the page is laid out once.
    const boxes = lines.map(line => (line.node.isConnected ? line.range.getBoundingClientRect() : null))
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, window.innerWidth, window.innerHeight)

    lines.forEach((line, index) => {
      const share = (now - line.begins) / LINE_S
      const box = boxes[index]

      if (share <= 0 || share >= 1 || !box?.width) {
        return
      }

      const locked = Math.floor(share * (line.text.length + RAW_LETTERS)) - RAW_LETTERS
      let text = line.text.slice(0, Math.max(0, locked))

      for (let at = Math.max(0, locked); at < Math.min(line.text.length, locked + RAW_LETTERS); at += 1) {
        text += line.text[at] === ' ' ? ' ' : glyph()
      }

      context.font = line.font
      context.letterSpacing = line.spacing
      context.fillStyle = line.color
      context.fillText(text, box.left, box.top + context.measureText('x').fontBoundingBoxAscent)
    })

    lines = lines.filter(line => {
      const done = now - line.begins >= LINE_S

      if (done) {
        fresh.delete(line.range)
      }

      return !done
    })
    handle = requestAnimationFrame(frame)
  }

  CSS.highlights.set(HIGHLIGHT, fresh)
  canvas.className = 'page-unlock'
  canvas.width = Math.round(window.innerWidth * ratio)
  canvas.height = Math.round(window.innerHeight * ratio)
  document.body.append(canvas)
  take()
  watch.observe(page, { childList: true, subtree: true })
  frame()

  return stop
}
