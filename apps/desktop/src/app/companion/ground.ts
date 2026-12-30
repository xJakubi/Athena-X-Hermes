import type { Point } from './travel'

/**
 * Where he may be. He looks at the page as it is: a place counts as free only if none of him would sit on
 * text or on something the user can click, so no page needs to know about him.
 */

/** The part of him that is really there, without the empty edges of his canvas. */
export interface Figure {
  height: number
  width: number
}

export interface Ledge {
  left: number
  right: number
  y: number
}

export interface Home {
  at: Point
  /** There was no room, so half of him stays behind the window's edge. */
  peek: boolean
}

interface Box {
  bottom: number
  left: number
  right: number
  top: number
}

/** The live stage as a whole: much of its text lets the pointer through, so asking point by point finds nothing there.
 *  The place of a picture too, also while it is still empty: he would stand in it when the picture comes. */
const CONTROLS =
  '.live-stage, .image-frame, [data-slot="aui_generated-image"], .usage-chart, .usage-table, a, button, input, textarea, select, iframe, webview, video, img, pre, [contenteditable="true"], [role="button"], ' +
  '[role="slider"], [role="switch"], [role="radio"], [role="option"], [role="menuitem"]'

/** Menus and dialogs come and go above him, so he covers nothing of them and need not make way. */
const NOT_UNDER_HIM = '.companion, [role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]'

/** Words under a see-through layer of the thread: a point finds that layer, never them. So they are measured. */
const COVERED_WORDS = '.studio-welcome :is(h2, p)'

/** Tabs and window buttons; above this the window is dragged, and he could not be reached. */
const TOP_BAR = 56
const EDGE = 10
/** Closer than the smallest line of text is tall, so none slips between two samples. */
const SAMPLE = 15

const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

function hasText(element: Element, box: Box): boolean {
  for (const node of element.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue?.trim()) {
      continue
    }

    const range = document.createRange()
    range.selectNodeContents(node)

    if ([...range.getClientRects()].some(rect => overlaps(rect, box))) {
      return true
    }
  }

  return false
}

/** An `inert` one belongs to a chat kept ready behind this one. */
function touchesCoveredWords(box: Box): boolean {
  return [...document.querySelectorAll(COVERED_WORDS)].some(element => {
    if (element.closest('[inert]') || !element.textContent?.trim()) {
      return false
    }

    const range = document.createRange()
    range.selectNodeContents(element)

    return [...range.getClientRects()].some(rect => overlaps(rect, box))
  })
}

/** The topmost thing at a point that is not him or a passing menu. The whole stack is only asked for where one is on top:
 *  that costs several times as much, and he asks at about a hundred points. */
function elementUnder(x: number, y: number): Element | undefined {
  const top = document.elementFromPoint(x, y)

  return top?.closest(NOT_UNDER_HIM)
    ? document.elementsFromPoint(x, y).find(element => !element.closest(NOT_UNDER_HIM))
    : (top ?? undefined)
}

export function isClear(box: Box): boolean {
  if (box.left < 0 || box.right > window.innerWidth || box.top < TOP_BAR || box.bottom > window.innerHeight) {
    return false
  }

  if (touchesCoveredWords(box)) {
    return false
  }

  const seen = new Set<Element>()
  const columns = Math.max(1, Math.ceil((box.right - box.left) / SAMPLE))
  const rows = Math.max(1, Math.ceil((box.bottom - box.top) / SAMPLE))

  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      const x = box.left + 1 + ((box.right - box.left - 2) * column) / columns
      const y = box.top + 1 + ((box.bottom - box.top - 2) * row) / rows
      const under = elementUnder(x, y)

      if (under && !seen.has(under)) {
        seen.add(under)

        if (under.closest(CONTROLS) || hasText(under, box)) {
          return false
        }
      }
    }
  }

  return true
}

export const boxOf = ({ x, y }: Point, { height, width }: Figure): Box => ({
  bottom: y - 2,
  left: x - width / 2,
  right: x + width / 2,
  top: y - height
})

export const isFree = (at: Point, figure: Figure): boolean => isClear(boxOf(at, figure))

/** The bottom edge of the page, just above the status bar. */
export function floorLine(): number {
  const bar = document.querySelector('[data-slot="portal-status-bar"]')?.getBoundingClientRect()

  return Math.round(bar && bar.height > 0 ? bar.top - 9 : window.innerHeight - 8)
}

/** What he can walk on: the bottom of the page and the top of the message box. */
export function findLedges({ width }: Figure): Ledge[] {
  const half = width / 2 + EDGE
  const ledges: Ledge[] = [{ left: half, right: window.innerWidth - half, y: floorLine() }]

  for (const element of document.querySelectorAll('[data-slot="composer-surface"]')) {
    const box = element.getBoundingClientRect()

    if (box.width > width * 2 && box.top > TOP_BAR * 3) {
      ledges.push({ left: box.left + half, right: box.right - half, y: Math.round(box.top) })
    }
  }

  return ledges
}

/** A free place on some ledge, or null. A few tries: finding none only means he stays where he is. */
export function findStroll(figure: Figure, random: () => number, tries = 8): null | Point {
  const ledges = findLedges(figure)

  for (let attempt = 0; attempt < tries; attempt += 1) {
    const ledge = ledges[Math.floor(random() * ledges.length)]!
    const at = { x: Math.round(ledge.left + random() * (ledge.right - ledge.left)), y: ledge.y }

    if (ledge.right > ledge.left && isFree(at, figure)) {
      return at
    }
  }

  return null
}

export function isWayFree(from: Point, to: Point, figure: Figure): boolean {
  const steps = Math.ceil(Math.abs(to.x - from.x) / figure.width)

  for (let step = 1; step < steps; step += 1) {
    if (!isFree({ x: from.x + ((to.x - from.x) * step) / steps, y: to.y }, figure)) {
      return false
    }
  }

  return true
}

export const cornerOf = ({ height, width }: Figure): Point => ({
  x: Math.round(window.innerWidth - width / 2 - EDGE - 12),
  y: Math.round(TOP_BAR + height + 14)
})

/** Half of him behind the window's right edge, in the margin that text keeps. */
export const edgeOf = (figure: Figure): Home => ({
  at: { x: window.innerWidth + 4, y: Math.round(cornerOf(figure).y + 40) },
  peek: true
})

/** His own spot if the user gave him one, else the top right, else the first free place down that side. */
export function findHome(figure: Figure, chosen: null | Point): Home {
  const corner = cornerOf(figure)
  const floor = floorLine()

  if (chosen && isFree(chosen, figure)) {
    return { at: chosen, peek: false }
  }

  for (let y = corner.y; y <= floor; y += 40) {
    const at = { x: corner.x, y }

    if (isFree(at, figure)) {
      return { at, peek: false }
    }
  }

  for (let x = corner.x - figure.width; x > figure.width; x -= figure.width) {
    const at = { x, y: floor }

    if (isFree(at, figure)) {
      return { at, peek: false }
    }
  }

  return edgeOf(figure)
}
