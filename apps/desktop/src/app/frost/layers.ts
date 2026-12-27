/** What lies behind the glass, in the canvas's own pixels, so it stands exactly where the page shows it. */

export const FLOOR = '#0b0b0d'

/** Draws a picture on a ground of this size. `ratio`: canvas pixels for one pixel of the page. */
export type Layer = (context: OffscreenCanvasRenderingContext2D, width: number, height: number, ratio: number) => void

/** The place of an image in the frame: as large as fits, never larger than it is. The finished one is shown the same way. */
export function placeImage(width: number, height: number, frameWidth: number, frameHeight: number) {
  const scale = Math.min(1, frameWidth / width, frameHeight / height)

  return {
    height: height * scale,
    width: width * scale,
    x: (frameWidth - width * scale) / 2,
    y: (frameHeight - height * scale) / 2
  }
}

/** A preview, placed where the finished picture will be. */
export const previewLayer =
  (image: HTMLImageElement): Layer =>
  (context, width, height, ratio) => {
    const place = placeImage(image.naturalWidth * ratio, image.naturalHeight * ratio, width, height)
    context.drawImage(image, place.x, place.y, place.width, place.height)
  }

/** The pictures as they stand on the page under the canvas: one, or several beside each other. */
export const shownLayer =
  (canvas: Element, images: readonly HTMLImageElement[]): Layer =>
  (context, _width, _height, ratio) => {
    const origin = canvas.getBoundingClientRect()

    for (const image of images) {
      const box = image.getBoundingClientRect()
      const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight)
      const width = image.naturalWidth * scale
      const height = image.naturalHeight * scale

      context.drawImage(
        image,
        (box.left - origin.left + (box.width - width) / 2) * ratio,
        (box.top - origin.top + (box.height - height) / 2) * ratio,
        width * ratio,
        height * ratio
      )
    }
  }
