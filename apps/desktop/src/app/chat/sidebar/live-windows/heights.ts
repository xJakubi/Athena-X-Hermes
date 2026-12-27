import type { Fold } from './fold'

const folds = new WeakMap<Element, { fold: Fold; written: () => number }>()

/** Tells the list how far a row's windows still have to move. `written` is the height the page has now. */
export function reportHeight(block: Element, fold: Fold, written: () => number): () => void {
  folds.set(block, { fold, written })

  return () => void folds.delete(block)
}

export const LIVE_BLOCK = 'live-windows'

/**
 * What to add to a measured row to get the height it is on its way to. A windowed list that counts with this height
 * gets one number for the whole movement, instead of a new one and a render on every frame.
 */
export function heightToCome(row: Element): number {
  let sum = 0

  for (const block of row.querySelectorAll(`[data-slot="${LIVE_BLOCK}"]`)) {
    const known = folds.get(block)
    sum += known ? known.fold.goal - known.written() : 0
  }

  return sum
}
