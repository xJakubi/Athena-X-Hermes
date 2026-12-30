import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'

import { prefersReducedMotion } from '@/hooks/use-media-query'

import { metalLook } from './plates'

/** The window opens as a line of light that parts, and closes the same way back. */
export const $slit = atom<'closing' | 'opening' | null>(null)

const OPEN_MS = 780
const CLOSE_MS = 430
/** By then the window is gone, unless a question ("a chat is still working") or the tray kept it. */
const STILL_HERE_MS = 450

const openSlit = () => $slit.set('opening')

/** Asks for the theme alone: at the very start the plates are not struck yet, and the shutters are plain CSS. */
export function openThroughSlit(): void {
  if (document.documentElement.dataset.hermesTheme?.startsWith('studio') && !prefersReducedMotion()) {
    openSlit()
  }
}

/** Shuts the window with the slit, then really closes it. */
export function closeThroughSlit(close: () => void): void {
  if (!metalLook() || prefersReducedMotion()) {
    close()

    return
  }

  $slit.set('closing')
  window.setTimeout(() => {
    close()
    window.setTimeout(() => {
      if (document.visibilityState === 'visible') {
        openSlit()
      } else {
        // In the tray: it opens when it is taken out again.
        document.addEventListener('visibilitychange', openSlit, { once: true })
      }
    }, STILL_HERE_MS)
  }, CLOSE_MS)
}

export function WindowSlit() {
  const slit = useStore($slit)

  useEffect(() => {
    if (slit === 'opening') {
      const timer = window.setTimeout(() => $slit.set(null), OPEN_MS)

      return () => window.clearTimeout(timer)
    }
  }, [slit])

  return (
    slit &&
    createPortal(
      <div aria-hidden className="window-slit" data-slit={slit} key={slit}>
        <i />
        <i />
      </div>,
      document.body
    )
  )
}
