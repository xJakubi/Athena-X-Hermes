import { useEffect, useRef } from 'react'

const GLYPHS = '01<>/\\[]{}#%&*+=$?!;:ΔΣΞΛΨΩ§IVXLCDM'

export const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]!

const PER_SECOND = 70
const SCRAMBLED = 6

/** Text that arrives scrambled and locks from the left. It writes its own node, so a run costs React nothing. */
export function Decoded({ className, still, text }: { className?: string; still: boolean; text: string }) {
  const host = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const node = host.current

    if (!node) {
      return
    }

    if (still) {
      node.textContent = text

      return
    }

    const began = performance.now()
    let handle = 0

    const draw = () => {
      const locked = Math.floor(((performance.now() - began) / 1000) * PER_SECOND) - SCRAMBLED

      if (locked >= text.length) {
        node.textContent = text

        return
      }

      const until = Math.min(text.length, locked + SCRAMBLED)
      let raw = ''

      for (let i = Math.max(0, locked); i < until; i += 1) {
        raw += text[i] === ' ' ? ' ' : glyph()
      }

      node.textContent = text.slice(0, Math.max(0, locked)) + raw
      handle = requestAnimationFrame(draw)
    }

    draw()

    return () => cancelAnimationFrame(handle)
  }, [still, text])

  return <span className={className} ref={host} />
}
