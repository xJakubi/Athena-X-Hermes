import { useEffect, useState } from 'react'

import { resolveMediaDisplaySrc } from '@/lib/media'

const THUMB_PX = 420

/** Small copies of finished images: the originals are megabytes each and a history shows dozens. */
const thumbs = new Map<string, Promise<string>>()

export async function decodeImage(source: string): Promise<HTMLImageElement> {
  const image = new Image()

  image.src = await resolveMediaDisplaySrc(source)
  await image.decode()

  return image
}

async function shrink(source: string): Promise<string> {
  const image = await decodeImage(source)
  const scale = Math.min(1, THUMB_PX / Math.min(image.naturalWidth, image.naturalHeight))
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(image.naturalWidth * scale)),
    Math.max(1, Math.round(image.naturalHeight * scale))
  )

  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)

  return URL.createObjectURL(await canvas.convertToBlob({ quality: 0.86, type: 'image/webp' }))
}

function thumbOf(source: string): Promise<string> {
  let thumb = thumbs.get(source)

  if (!thumb) {
    thumb = shrink(source)
    thumbs.set(source, thumb)
    // A failed read may work next time.
    thumb.catch(() => thumbs.delete(source))
  }

  return thumb
}

/** A displayable address for an image path, '' while it loads, null when it cannot be read. */
export function useImageSrc(source: string, { enabled = true, thumb = false } = {}): null | string {
  const [loaded, setLoaded] = useState<{ source: string; src: null | string } | null>(null)

  useEffect(() => {
    if (!enabled) {
      return
    }

    let stale = false
    const settle = (src: null | string) => !stale && setLoaded({ source, src })

    void (thumb ? thumbOf(source) : resolveMediaDisplaySrc(source)).then(settle, () => settle(null))

    return () => {
      stale = true
    }
  }, [enabled, source, thumb])

  return loaded?.source === source ? loaded.src : ''
}

export const readFileAsDataUrl = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read that file.'))
    reader.readAsDataURL(file)
  })
