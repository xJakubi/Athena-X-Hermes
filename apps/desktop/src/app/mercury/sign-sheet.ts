import { RAIN, RAIN_FONT } from './signs'

/**
 * The falling signs, drawn once and copied from then on. Setting a letter costs a canvas many times what copying a
 * picture of it does, and there are up to a thousand of them in every frame.
 */

const CELL = 22
const GLOW_CELL = 44
const FONT = `500 13px ${RAIN_FONT}`
const PLACES = new Map([...RAIN].map((sign, index) => [sign, index]))

interface Sheet {
  /** False while the font was still loading, so it is drawn again. */
  final: boolean
  picture: ImageBitmap
  ratio: number
}

const sheets = new Map<string, Sheet>()

function draw(color: string, glow: null | string, cell: number, ratio: number): null | Sheet {
  const canvas = new OffscreenCanvas(PLACES.size * cell * ratio, cell * ratio)
  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  context.scale(ratio, ratio)
  context.font = FONT
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = color

  if (glow) {
    context.shadowColor = glow
    // A shadow is not scaled with the drawing.
    context.shadowBlur = 8
  }

  for (const [sign, place] of PLACES) {
    context.fillText(sign, (place + 0.5) * cell, cell / 2)
  }

  return { final: document.fonts.check(FONT), picture: canvas.transferToImageBitmap(), ratio }
}

/** Puts signs of one color on a canvas, centered on a point. `ratio` is how many pixels of the canvas make one unit. */
export function signPen(
  context: CanvasRenderingContext2D,
  ratio: number,
  color: string,
  glow: null | string = null
): (sign: string, x: number, y: number, alpha: number) => void {
  const key = `${color}|${glow}`
  const cell = glow ? GLOW_CELL : CELL
  let sheet = sheets.get(key) ?? null

  if (!sheet || sheet.ratio !== ratio || (!sheet.final && document.fonts.check(FONT))) {
    sheet?.picture.close()
    sheet = draw(color, glow, cell, ratio)

    if (!sheet) {
      return () => undefined
    }

    sheets.set(key, sheet)
  }

  const { picture } = sheet
  const side = cell * ratio

  return (sign, x, y, alpha) => {
    const place = PLACES.get(sign)

    if (place !== undefined && alpha > 0.004) {
      context.globalAlpha = Math.min(1, alpha)
      // On whole pixels, so a copied sign is as sharp as a written one.
      context.drawImage(
        picture,
        place * side,
        0,
        side,
        side,
        Math.round((x - cell / 2) * ratio) / ratio,
        Math.round((y - cell / 2) * ratio) / ratio,
        cell,
        cell
      )
    }
  }
}
