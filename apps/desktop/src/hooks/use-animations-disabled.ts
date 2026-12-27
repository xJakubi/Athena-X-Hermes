import { useEffect, useState } from 'react'

/** True when motion is off for this window: the OS preference OR the renderer's own pause switch. */
export function animationsDisabled(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.hasAttribute('data-renderer-animations-paused')) {
    return true
  }

  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** In a module of its own, without any store: basic controls such as the switch use it too. */
export function useAnimationsDisabled(enabled = true): boolean {
  const [disabled, setDisabled] = useState(animationsDisabled)

  useEffect(() => {
    if (!enabled) {
      return
    }

    const read = () => setDisabled(animationsDisabled())
    read()
    const query = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null

    query?.addEventListener?.('change', read)

    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(read)

    observer?.observe(document.documentElement, {
      attributeFilter: ['data-renderer-animations-paused'],
      attributes: true
    })

    return () => {
      query?.removeEventListener?.('change', read)
      observer?.disconnect()
    }
  }, [enabled])

  return disabled
}
