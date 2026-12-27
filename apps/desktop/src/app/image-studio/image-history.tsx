import type { ImageRecord } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { Button } from '@/components/ui/button'

import { useImageSrc } from './image-src'
import { $imageError, $imageNextPage, $imageRecords, $shownImage, loadMoreImages } from './images-store'

const MORPH = 'studio-image'

/** Put a record on the stage; its thumbnail grows into the large view. */
function show(record: ImageRecord, thumb: HTMLElement): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const stage = document.querySelector('.images-main')

  if (!stage || reduced) {
    $shownImage.set(record.id)
    stage?.scrollIntoView({ block: 'start' })

    return
  }

  thumb.style.viewTransitionName = MORPH

  const transition = document.startViewTransition(() => {
    thumb.style.viewTransitionName = ''
    flushSync(() => $shownImage.set(record.id))
    stage.scrollIntoView({ block: 'start' })

    const results = stage.querySelector<HTMLElement>('.image-results')

    if (results) {
      results.style.viewTransitionName = MORPH
    }
  })

  void transition.finished.finally(() => {
    const results = stage.querySelector<HTMLElement>('.image-results')

    if (results) {
      results.style.viewTransitionName = ''
    }
  })
}

function Card({ active, record }: { active: boolean; record: ImageRecord }) {
  const card = useRef<HTMLButtonElement | null>(null)
  const [seen, setSeen] = useState(false)
  const [first] = record.images
  const src = useImageSrc(first?.path ?? '', { enabled: seen && Boolean(first), thumb: true })

  // Reading and shrinking an original is real work: only for cards about to be looked at.
  useEffect(() => {
    const element = card.current

    if (!element) {
      return
    }

    const watch = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setSeen(true)
          watch.disconnect()
        }
      },
      { rootMargin: '300px' }
    )

    watch.observe(element)

    return () => watch.disconnect()
  }, [])

  return (
    <button
      aria-current={active ? 'true' : undefined}
      aria-label={record.prompt}
      onClick={event => show(record, event.currentTarget)}
      ref={card}
      type="button"
    >
      {src ? <img alt="" src={src} /> : src === null && <em>File missing</em>}
      {record.images.length > 1 && <b>{record.images.length}</b>}
      <span>{record.prompt}</span>
    </button>
  )
}

export function ImageHistory({ shown }: { shown: null | string }) {
  const records = useStore($imageRecords)
  const next = useStore($imageNextPage)

  if (!records.length) {
    return null
  }

  return (
    <section aria-label="Earlier images" className="image-history">
      <h2>Made so far</h2>
      <div>
        {records.map(record => (
          <Card active={record.id === shown} key={record.id} record={record} />
        ))}
      </div>
      {next && (
        <Button
          onClick={() =>
            void loadMoreImages().catch(error => {
              $imageNextPage.set(next)
              $imageError.set(error instanceof Error ? error.message : String(error))
            })
          }
          variant="outline"
        >
          Show older
        </Button>
      )}
    </section>
  )
}
