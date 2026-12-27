import { glyph } from './decoded'

/**
 * Letters that arrive scrambled and lock into place as they are typed, fall when deleted, and fly up when sent.
 *
 * The editor's text is never touched: the real letter is made transparent through a CSS highlight while a stand-in is
 * drawn over it, so undo, input methods, mentions and the caret all work as if this were not here.
 */

const HIGHLIGHT = 'studio-fresh'
/** More than this at once is a paste to read, not a line to watch. */
const MOST = 160
const SHARDS = 140

interface Cell {
  born: number
  char: string
  lock: number
  node: HTMLSpanElement
  range: Range
  turned: number
}

interface Shard {
  life: number
  node: HTMLSpanElement
  vx: number
  vy: number
  x: number
  y: number
}

interface Spot {
  char: string
  x: number
  y: number
}

function freshLetters(): Highlight {
  const found = CSS.highlights.get(HIGHLIGHT)

  if (found) {
    return found
  }

  const made = new Highlight()
  CSS.highlights.set(HIGHLIGHT, made)

  return made
}

const between = (low: number, high: number) => low + Math.random() * (high - low)

export function decodeTyping(editor: HTMLElement, layer: HTMLElement): () => void {
  const fresh = freshLetters()
  let cells: Cell[] = []
  let shards: Shard[] = []
  let before = editor.textContent?.length ?? 0
  let sent: { at: number; spots: Spot[] } = { at: 0, spots: [] }
  let handle = 0
  let last = 0

  const make = (kind: 'cell' | 'shard', char: string) => {
    const node = document.createElement('span')
    node.className = `decode-${kind}`
    node.textContent = char
    layer.append(node)

    return node
  }

  const drop = (cell: Cell) => {
    fresh.delete(cell.range)
    cell.node.remove()
  }

  const wake = () => {
    if (!handle) {
      const { font, letterSpacing } = getComputedStyle(editor)
      Object.assign(layer.style, { font, letterSpacing })
      last = performance.now()
      handle = requestAnimationFrame(frame)
    }
  }

  const throwShard = ({ char, x, y }: Spot, vx: number, vy: number, life: number) => {
    if (shards.length < SHARDS) {
      shards.push({ life, node: make('shard', char), vx, vy, x, y })
    }
  }

  function frame(now: number) {
    const seconds = Math.min(0.04, (now - last) / 1000)
    const origin = layer.getBoundingClientRect()
    const view = editor.getBoundingClientRect()
    last = now
    // Every place is read before anything is written, so the page is laid out once.
    const boxes = cells.map(cell => (cell.range.collapsed ? null : cell.range.getBoundingClientRect()))

    cells = cells.filter((cell, index) => {
      const box = boxes[index]
      const age = (now - cell.born) / 1000

      if (!box || !box.width || age > cell.lock + 0.24) {
        drop(cell)

        return false
      }

      const style = cell.node.style
      const seen = age >= 0 && box.top > view.top - 4 && box.bottom < view.bottom + 4
      style.opacity = seen ? '1' : '0'
      style.transform = `translate(${(box.left - origin.left).toFixed(1)}px, ${(box.top - origin.top).toFixed(1)}px)`
      style.width = `${box.width.toFixed(1)}px`
      style.height = `${box.height.toFixed(1)}px`

      if (age >= cell.lock) {
        if (cell.node.dataset.locked === undefined) {
          cell.node.dataset.locked = ''
          cell.node.textContent = cell.char
        }
      } else if (now - cell.turned > 38) {
        cell.turned = now
        cell.node.textContent = glyph()
      }

      return true
    })

    shards = shards.filter(shard => {
      shard.life -= seconds
      shard.vy += 560 * seconds
      shard.x += shard.vx * seconds
      shard.y += shard.vy * seconds

      if (shard.life <= 0) {
        shard.node.remove()

        return false
      }

      shard.node.style.transform = `translate(${shard.x.toFixed(1)}px, ${shard.y.toFixed(1)}px)`
      shard.node.style.opacity = String(Math.min(1, shard.life * 2.6))

      if (Math.random() < 0.22) {
        shard.node.textContent = glyph()
      }

      return true
    })

    handle = cells.length || shards.length ? requestAnimationFrame(frame) : 0
  }

  /** Where a stretch of text stands now, relative to the layer. */
  const spotsOf = (node: Text, from: number, to: number): Spot[] => {
    const origin = layer.getBoundingClientRect()
    const range = document.createRange()
    const spots: Spot[] = []

    for (let i = from; i < to; i += 1) {
      const char = node.data[i]!

      if (char.trim()) {
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const box = range.getBoundingClientRect()
        spots.push({ char, x: box.left - origin.left, y: box.top - origin.top })
      }
    }

    return spots
  }

  const caret = (): null | { node: Text; offset: number } => {
    const { focusNode, focusOffset, isCollapsed } = window.getSelection() ?? {}

    return focusNode instanceof Text && isCollapsed && editor.contains(focusNode)
      ? { node: focusNode, offset: focusOffset ?? 0 }
      : null
  }

  const onInput = (event: Event) => {
    const now = editor.textContent?.length ?? 0
    const added = now - before
    before = now

    if (added <= 0 || added > MOST || (event instanceof InputEvent && event.isComposing)) {
      return
    }

    const at = caret()

    if (!at) {
      return
    }

    const from = Math.max(0, at.offset - added)
    const apart = Math.min(18, 600 / added)
    const born = performance.now()

    for (let i = from; i < at.offset; i += 1) {
      const char = at.node.data[i]!

      if (char.trim()) {
        const range = document.createRange()
        range.setStart(at.node, i)
        range.setEnd(at.node, i + 1)
        fresh.add(range)
        cells.push({
          born: born + (i - from) * apart,
          char,
          lock: between(0.16, 0.34),
          node: make('cell', glyph()),
          range,
          turned: 0
        })
      }
    }

    // Too many at once: the oldest lock now.
    cells.splice(0, Math.max(0, cells.length - MOST)).forEach(drop)
    wake()
  }

  const onBeforeInput = (event: InputEvent) => {
    const at = event.inputType === 'deleteContentBackward' ? caret() : null

    if (at && at.offset > 0) {
      for (const spot of spotsOf(at.node, at.offset - 1, at.offset)) {
        throwShard(spot, between(-45, 45), between(-130, -40), 0.45)
      }

      wake()
    }
  }

  /** The draft is cleared by code, after the key or the button, so its letters are placed when that happens. */
  const remember = () => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
    const spots: Spot[] = []

    while (spots.length < SHARDS && walker.nextNode()) {
      const node = walker.currentNode as Text
      spots.push(...spotsOf(node, 0, Math.min(node.length, SHARDS - spots.length)))
    }

    sent = { at: performance.now(), spots }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      remember()
    }
  }

  const onPress = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target.closest('button') && !editor.contains(event.target)) {
      remember()
    }
  }

  const cleared = new MutationObserver(() => {
    const length = editor.textContent?.length ?? 0

    if (length === 0 && before > 0 && performance.now() - sent.at < 1500) {
      const middle = layer.getBoundingClientRect().width / 2

      for (const spot of sent.spots) {
        throwShard(spot, (middle - spot.x) * 0.9 + between(-50, 50), between(-430, -210), between(0.45, 0.75))
      }

      sent = { at: 0, spots: [] }
      cells.forEach(drop)
      cells = []
      wake()
    }

    if (length === 0) {
      before = 0
    }
  })

  const root = editor.closest('[data-slot="composer-root"]') ?? editor
  editor.addEventListener('input', onInput)
  editor.addEventListener('beforeinput', onBeforeInput)
  editor.addEventListener('keydown', onKeyDown, true)
  root.addEventListener('pointerdown', onPress as EventListener, true)
  cleared.observe(editor, { characterData: true, childList: true, subtree: true })

  return () => {
    cancelAnimationFrame(handle)
    cleared.disconnect()
    editor.removeEventListener('input', onInput)
    editor.removeEventListener('beforeinput', onBeforeInput)
    editor.removeEventListener('keydown', onKeyDown, true)
    root.removeEventListener('pointerdown', onPress as EventListener, true)
    cells.forEach(drop)
    layer.replaceChildren()
  }
}
