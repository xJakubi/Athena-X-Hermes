import type { GeneratedImage, ImageRecord } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Zoomable } from '@/components/ui/zoomable'

import { ImageForge } from './image-forge'
import { type GlassState, nextGlass } from './image-glass'
import { decodeImage, useImageSrc } from './image-src'
import {
  $imageError,
  $imageJob,
  $imageRecords,
  cancelImages,
  createImages,
  editFrom,
  reuseRecord
} from './images-store'

async function copyImage(path: string): Promise<void> {
  const image = await decodeImage(path)
  const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight)

  canvas.getContext('2d')?.drawImage(image, 0, 0)
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': canvas.convertToBlob({ type: 'image/png' }) })])
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100)

    return () => window.clearInterval(id)
  }, [])

  return <time>{(Math.max(0, now - since) / 1000).toFixed(1)}s</time>
}

function Finished({
  image,
  onMask,
  onReady,
  prompt
}: {
  image: GeneratedImage
  onMask: (path: string) => void
  /** The picture can be seen, or never will be. */
  onReady: (path: string) => void
  prompt: string
}) {
  const src = useImageSrc(image.path)
  const [copied, setCopied] = useState(false)
  const reveal = window.hermesDesktop?.revealPath
  const settle = () => onReady(image.path)

  useEffect(() => {
    if (src === null) {
      onReady(image.path)
    }
  }, [image.path, onReady, src])

  if (src === null) {
    return (
      <figure className="image-finished" data-missing="">
        <p>This file was moved or deleted.</p>
      </figure>
    )
  }

  return (
    <figure className="image-finished">
      {src && (
        <Zoomable label="Open full size">
          <img
            alt={prompt}
            onError={settle}
            onLoad={event => void event.currentTarget.decode().then(settle, settle)}
            src={src}
          />
        </Zoomable>
      )}
      <figcaption>
        <Button onClick={() => onMask(image.path)} size="sm" variant="secondary">
          Edit an area
        </Button>
        <Button onClick={() => editFrom(image.path)} size="sm" variant="secondary">
          Use as input
        </Button>
        <Button
          onClick={() =>
            void copyImage(image.path).then(
              () => setCopied(true),
              () => $imageError.set('That image could not be copied.')
            )
          }
          size="sm"
          variant="secondary"
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
        {reveal && (
          <Button onClick={() => void reveal(image.path)} size="sm" variant="secondary">
            Show in folder
          </Button>
        )}
      </figcaption>
    </figure>
  )
}

function details(record: ImageRecord): string {
  const [first] = record.images

  return [
    first?.width && first.height ? `${first.width} × ${first.height}` : null,
    record.settings.quality ? `${record.settings.quality} quality` : null,
    record.masked ? 'area edited' : record.input_images ? `from ${record.input_images} images` : null,
    record.model
  ]
    .filter(Boolean)
    .join('  ·  ')
}

/** The one large view: what is being made, what went wrong, or what was made. */
export function ImageStage({ onMask, record }: { onMask: (path: string) => void; record: ImageRecord | null }) {
  const job = useStore($imageJob)
  const error = useStore($imageError)
  const newest = useStore($imageRecords)[0]?.id ?? null
  const [glass, setGlass] = useState<GlassState | null>(null)
  const [seen, setSeen] = useState<readonly string[]>([])
  const next = nextGlass(glass, job, newest)

  if (next !== glass) {
    setGlass(next)
  }

  const onDone = useCallback(() => setGlass(now => now && { ...now, phase: 'gone' }), [])
  const onReady = useCallback((path: string) => setSeen(all => (all.includes(path) ? all : [...all, path])), [])
  const count = job?.preview?.count ?? 0

  return (
    <div className="image-stage">
      {error && !job && (
        <div className="image-error" role="alert">
          <p>{error}</p>
          <Button onClick={() => void createImages()} size="sm" variant="outline">
            Try again
          </Button>
          <Button onClick={() => $imageError.set(null)} size="sm" variant="ghost">
            Dismiss
          </Button>
        </div>
      )}
      <div className={job ? 'image-frame image-making' : 'image-frame'} data-previews={job ? count : undefined}>
        {!job &&
          (record ? (
            <div
              className="image-results"
              data-count={Math.min(4, record.images.length)}
              // Its picture came out from behind the glass, so it does not develop a second time.
              data-revealed={next?.made === record.id ? '' : undefined}
              key={record.id}
            >
              {record.images.map(image => (
                <Finished image={image} key={image.path} onMask={onMask} onReady={onReady} prompt={record.prompt} />
              ))}
            </div>
          ) : (
            <p className="image-empty">Describe an image below and it appears here.</p>
          ))}
        {next && next.phase !== 'gone' && (
          <ImageForge
            key={next.id}
            onDone={onDone}
            phase={next.phase}
            preview={job?.preview ?? null}
            ready={!!record && record.images.every(image => seen.includes(image.path))}
          />
        )}
      </div>
      {job ? (
        <footer className="image-about">
          <span role="status">{count ? `Preview ${count}` : 'Making your image'}</span>
          <Elapsed since={job.startedAt} />
          <Button onClick={cancelImages} size="sm" variant="ghost">
            Cancel
          </Button>
        </footer>
      ) : (
        record && (
          <div className="image-about">
            <p title={record.prompt}>{record.prompt}</p>
            <span>{details(record)}</span>
            <Button onClick={() => reuseRecord(record)} size="sm" variant="ghost">
              Use these settings
            </Button>
          </div>
        )
      )}
    </div>
  )
}
