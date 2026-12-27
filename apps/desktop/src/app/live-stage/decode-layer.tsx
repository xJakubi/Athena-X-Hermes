import { type RefObject, useEffect, useRef } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'

import { decodeTyping } from './decode-typing'

/** Sits beside the editor, in the same positioned box, and draws the letters that are still being decoded. */
export function DecodeLayer({ editorRef }: { editorRef: RefObject<HTMLDivElement | null> }) {
  const layer = useRef<HTMLSpanElement>(null)
  const still = useAnimationsDisabled()

  useEffect(() => {
    if (!still && editorRef.current && layer.current && typeof Highlight !== 'undefined') {
      return decodeTyping(editorRef.current, layer.current)
    }
  }, [editorRef, still])

  return <span aria-hidden className="decode-layer" ref={layer} />
}
