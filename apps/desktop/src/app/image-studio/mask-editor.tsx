import { type PointerEvent, useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'

import { decodeImage } from './image-src'

interface Stroke {
  points: [number, number][]
  width: number
}

function trace(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, { points, width }: Stroke): void {
  const [first, ...rest] = points

  if (!first) {
    return
  }

  context.lineWidth = width
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.beginPath()
  context.moveTo(...first)
  // A dot is a line to itself.
  context.lineTo(...first)
  rest.forEach(point => context.lineTo(...point))
  context.stroke()
}

/** The mask the model reads: opaque keeps the picture, a hole is where it may paint. */
async function exportMask(width: number, height: number, strokes: readonly Stroke[]): Promise<string> {
  const canvas = document.createElement('canvas')

  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d')!

  context.fillRect(0, 0, width, height)
  context.globalCompositeOperation = 'destination-out'
  strokes.forEach(stroke => trace(context, stroke))

  return canvas.toDataURL('image/png')
}

/** Paint over the part of an image that may change. */
export function MaskEditor({
  onCancel,
  onDone,
  source
}: {
  onCancel: () => void
  onDone: (mask: string) => void
  source: string
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const strokes = useRef<Stroke[]>([])
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [failed, setFailed] = useState(false)
  const [count, setCount] = useState(0)
  const [brush, setBrush] = useState(12)

  useEffect(() => {
    let stale = false

    void decodeImage(source).then(
      decoded => !stale && setImage(decoded),
      () => !stale && setFailed(true)
    )

    return () => {
      stale = true
    }
  }, [source])

  const repaint = () => {
    const surface = canvas.current
    const context = surface?.getContext('2d')

    if (!surface || !context) {
      return
    }

    context.clearRect(0, 0, surface.width, surface.height)
    context.strokeStyle = getComputedStyle(surface).color
    strokes.current.forEach(stroke => trace(context, stroke))
  }

  const at = (event: PointerEvent<HTMLCanvasElement> | globalThis.PointerEvent): [number, number] => {
    const surface = canvas.current!
    const box = surface.getBoundingClientRect()

    return [
      ((event.clientX - box.left) / box.width) * surface.width,
      ((event.clientY - box.top) / box.height) * surface.height
    ]
  }

  const undo = () => {
    strokes.current.pop()
    setCount(strokes.current.length)
    repaint()
  }

  if (failed) {
    return (
      <div className="image-mask" role="alert">
        <p>That image could not be opened.</p>
        <Button onClick={onCancel} variant="outline">
          Back
        </Button>
      </div>
    )
  }

  return (
    <div className="image-mask">
      <div className="image-mask-sheet">
        {image && (
          <>
            <img alt="" src={image.src} />
            <canvas
              aria-label="Paint the area to change"
              height={image.naturalHeight}
              onPointerDown={event => {
                event.currentTarget.setPointerCapture(event.pointerId)
                strokes.current.push({
                  points: [at(event)],
                  width: (brush / 100) * Math.min(image.naturalWidth, image.naturalHeight)
                })
                setCount(strokes.current.length)
                repaint()
              }}
              onPointerMove={event => {
                const stroke = strokes.current.at(-1)

                if (stroke && event.currentTarget.hasPointerCapture(event.pointerId)) {
                  // Every sample the mouse took since the last frame, so a fast stroke stays round.
                  stroke.points.push(...event.nativeEvent.getCoalescedEvents().map(at))
                  repaint()
                }
              }}
              ref={canvas}
              width={image.naturalWidth}
            />
          </>
        )}
      </div>
      <div className="image-mask-tools">
        <label>
          Brush
          <Slider max={40} min={2} onChange={event => setBrush(Number(event.target.value))} value={brush} />
        </label>
        <Button disabled={!count} onClick={undo} variant="ghost">
          Undo
        </Button>
        <span />
        <Button onClick={onCancel} variant="ghost">
          Cancel
        </Button>
        <Button
          disabled={!count || !image}
          onClick={() =>
            image && void exportMask(image.naturalWidth, image.naturalHeight, strokes.current).then(onDone)
          }
        >
          Use this area
        </Button>
      </div>
    </div>
  )
}
