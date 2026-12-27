import { useEffect, useRef } from 'react'

import { glyph } from '@/app/live-stage/decoded'

import { move, stop } from './ticker'

const PER_SECOND = 70
const SCRAMBLED = 6
const EVERY_S = 1 / 30

/** `text` with its first letters locked and the next few still signs. */
function scramble(text: string, locked: number): string {
  const from = Math.max(0, locked)
  let signs = ''

  for (let at = from; at < Math.min(text.length, locked + SCRAMBLED); at += 1) {
    signs += text[at] === ' ' ? ' ' : glyph()
  }

  return text.slice(0, from) + signs
}

/**
 * The live stage's decoding text for a list with dozens of them. It changes the letters of one text node in place: a
 * new node each time, as the stage does it, makes the browser check every `:has()` rule of the sidebar again, which
 * took ten times as long as everything else here together.
 */
export function LiveText({ className, still, text }: { className?: string; still: boolean; text: string }) {
  const host = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const letters = host.current?.firstChild

    if (!(letters instanceof Text)) {
      return
    }

    if (still) {
      letters.data = text

      return
    }

    let time = 0
    let wait = 0

    const step = (dt: number) => {
      time += dt
      wait -= dt
      const locked = Math.floor(time * PER_SECOND) - SCRAMBLED

      if (locked >= text.length) {
        letters.data = text

        return false
      }

      if (wait <= 0) {
        wait = EVERY_S
        letters.data = scramble(text, locked)
      }

      return true
    }

    step(0)
    move(step)

    return () => stop(step)
  }, [still, text])

  return (
    <span className={className} ref={host}>
      {'\u200b'}
    </span>
  )
}
