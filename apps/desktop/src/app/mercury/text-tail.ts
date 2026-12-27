/** One letter of a text that is spread over many nodes. */
export interface Letter {
  char: string
  node: Text
  offset: number
}

/** Formulas and controls are drawn from more letters than one sees. */
const NOT_PROSE = '.katex, button, [aria-hidden="true"], svg'

/**
 * The letters of `root` from `from` on, by their place in its whole text. Walked from the end, because an answer grows
 * there: the cost follows what is new, not how long the answer already is.
 */
export function lettersFrom(root: Node, length: number, from: number): Map<number, Letter> {
  const letters = new Map<number, Letter>()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let end = length

  for (let node = walker.lastChild() as null | Text; node && end > from; node = walker.previousNode() as null | Text) {
    const start = end - node.length

    if (!node.parentElement?.closest(NOT_PROSE)) {
      for (let index = Math.max(from, start); index < end; index += 1) {
        const char = node.data[index - start]!

        if (char.trim()) {
          letters.set(index, { char, node, offset: index - start })
        }
      }
    }

    end = start
  }

  return letters
}
