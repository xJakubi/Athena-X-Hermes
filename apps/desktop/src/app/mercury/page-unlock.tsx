import { useEffect } from 'react'
import { useLocation } from 'react-router'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'

import { unlockPage } from './unlock-page'

const SURFACE = '[data-page-surface], .profile-page, .usage-page'
/** Less than this is still an empty frame. */
const LEAST_LETTERS = 5
/** A page that takes longer than this to arrive just appears. */
const PATIENCE_MS = 700

/** The words of a page decode in place whenever another page opens. Chats are left alone: they are for reading. */
export function PageUnlock() {
  const { pathname, search } = useLocation()
  const still = useAnimationsDisabled()
  const page = `${pathname}?${new URLSearchParams(search).get('tab') ?? ''}`

  useEffect(() => {
    if (still) {
      return
    }

    const until = performance.now() + PATIENCE_MS
    let stop: (() => void) | undefined
    let handle = 0

    const look = () => {
      const surface = [...document.querySelectorAll<HTMLElement>(SURFACE)].findLast(
        element =>
          element.checkVisibility({ visibilityProperty: true }) && element.innerText.trim().length > LEAST_LETTERS
      )

      if (surface) {
        stop = unlockPage(surface)
      } else if (performance.now() < until) {
        handle = requestAnimationFrame(look)
      }
    }

    // One frame later the page that is leaving is gone.
    handle = requestAnimationFrame(look)

    return () => {
      cancelAnimationFrame(handle)
      stop?.()
    }
  }, [page, still])

  return null
}
