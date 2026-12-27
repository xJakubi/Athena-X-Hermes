import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'

import { FrostGlass, type FrostHandle } from '@/app/frost/frost-glass'
import { Glass, KEEP_MS } from '@/app/frost/frost-renderer'

/** Glass that is clearing now, by its picture. A chat builds a message anew when the turn ends, often just then. */
const clearing = new Map<string, Glass>()

export const isClearing = (id: null | string): boolean => id !== null && clearing.has(id)

interface ImageInTheMakingProps {
  /** Names the picture; null while there is none. */
  id: null | string
  image: RefObject<HTMLImageElement | null>
  /** The finished picture can be seen under the glass. */
  loaded: boolean
  onDone: () => void
}

/** A picture a chat is waiting for: the frosted glass of the Images page, which clears when the picture is there. */
export function ImageInTheMaking({ id, image, loaded, onDone }: ImageInTheMakingProps) {
  const handle = useRef<FrostHandle | null>(null)
  const [glass] = useState(() => (id && clearing.get(id)) || new Glass())

  useEffect(() => {
    if (!id) {
      return
    }

    clearing.set(id, glass)

    return () => {
      window.setTimeout(() => glass.users === 0 && clearing.delete(id), KEEP_MS)
    }
  }, [glass, id])

  useEffect(() => {
    if (loaded) {
      handle.current?.finish(image.current ? [image.current] : [])
    }
  }, [image, loaded])

  const done = useCallback(() => {
    if (id) {
      clearing.delete(id)
    }

    onDone()
  }, [id, onDone])

  return <FrostGlass glass={glass} handle={handle} onDone={done} />
}
