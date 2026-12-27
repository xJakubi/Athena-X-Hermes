import { EMBER, type Rgba, stampMetal } from '@/app/metal/engine'
import { box, CORNER } from '@/app/metal/shapes'

/**
 * Struck metal for everything there is a lot of. Each plate is drawn once by the metal engine and handed to CSS as a
 * nine-slice picture (`border-image`), so a page full of buttons costs what a page full of pictures costs.
 */

const WIDTH = 72
const HEIGHT = 48
const DARK: Rgba = [0.115, 0.12, 0.137, 1]
const SILVER: Rgba = [0.72, 0.75, 0.81, 1]
const PANEL: Rgba = [0.066, 0.068, 0.079, 1]
const NONE: Rgba = [0, 0, 0, 0]

interface Strike {
  face: Rgba
  ember?: boolean
  lit: number
}

/** A bevelled plate with a fine line struck inside it. */
function plate({ ember, face, lit }: Strike): null | string {
  return stampMetal(WIDTH, HEIGHT, ({ draw, height, width }) => {
    const [x, y] = [width / 2, height / 2]

    draw([box(x, y, x - 0.5, y - 0.5, { lit, r: CORNER, rim: 5.4 })], { face, halo: 0, ice: ember ? EMBER : undefined })
    draw([box(x, y, x - 7, y - 7, { r: 2, rim: 1.1 })], { alpha: face === SILVER ? 0.5 : 0.7, face: NONE, halo: 0 })

    return false
  })
}

const panel = (lit: number) =>
  stampMetal(WIDTH, HEIGHT, ({ draw, height, width }) => {
    draw([box(width / 2, height / 2, width / 2 - 0.5, height / 2 - 0.5, { lit, rim: 2.4 })], {
      face: PANEL,
      halo: 0
    })

    return false
  })

/** A small square plate: under lone icons and as the grip of a slider. */
const stud = (lit: number, face: Rgba) =>
  stampMetal(HEIGHT, HEIGHT, ({ draw, height }) => {
    draw([box(height / 2, height / 2, height / 2 - 1, height / 2 - 1, { lit, r: 7, rim: 6 })], { face, halo: 0 })

    return false
  })

const PLATES: Record<string, () => null | string> = {
  '--stud': () => stud(0.1, DARK),
  '--stud-lit': () => stud(0.7, [0.3, 0.33, 0.39, 1]),
  '--panel': () => panel(0.1),
  '--panel-lit': () => panel(0.75),
  '--plate': () => plate({ face: DARK, lit: 0.08 }),
  '--plate-bad': () => plate({ ember: true, face: [0.2, 0.075, 0.07, 1], lit: 0.45 }),
  '--plate-lit': () => plate({ face: [0.15, 0.158, 0.182, 1], lit: 0.6 }),
  '--plate-main': () => plate({ face: SILVER, lit: 0.1 }),
  '--plate-main-lit': () => plate({ face: [0.83, 0.86, 0.92, 1], lit: 0.6 })
}

/** Strikes every plate once. Without WebGL nothing is set and the plain controls stay. */
export function strikePlates(root: HTMLElement): void {
  if (root.dataset.plates !== undefined) {
    return
  }

  const struck = Object.entries(PLATES).map(([name, strike]) => [name, strike()] as const)

  if (struck.some(([, picture]) => !picture)) {
    return
  }

  for (const [name, picture] of struck) {
    root.style.setProperty(name, `url(${picture})`)
  }

  root.dataset.plates = ''
}

/** Whether the metal look is on. Off, in a plain theme or without WebGL, everything keeps its ordinary behaviour. */
export function metalLook(): boolean {
  const { hermesTheme = '', plates } = document.documentElement.dataset

  return plates !== undefined && hermesTheme.startsWith('studio')
}

const PLATED =
  ":is(button, a)[data-size][data-variant]:is([data-variant='default'], [data-variant='secondary'], [data-variant='outline'], [data-variant='destructive'], [data-variant='destructiveOutline']):not(:disabled)"

const TILT_DEG = 13

/** One listener for all of them: the plate under the pointer leans away from it. */
export function tiltPlates(): () => void {
  let leaning: HTMLElement | null = null

  const rest = () => {
    leaning?.style.removeProperty('transform')
    leaning = null
  }

  const lean = (event: PointerEvent) => {
    const found = event.target instanceof Element ? event.target.closest<HTMLElement>(PLATED) : null

    if (found !== leaning) {
      rest()
      // A button that is placed by its own transform keeps it.
      leaning = found && getComputedStyle(found).transform === 'none' ? found : null
    }

    if (leaning) {
      const box = leaning.getBoundingClientRect()
      const x = (event.clientX - box.left) / box.width - 0.5
      const y = (event.clientY - box.top) / box.height - 0.5
      // Long plates lean less: the same angle would lift their ends far off the page.
      const share = Math.min(1, 130 / box.width)
      const press = event.buttons ? 0.95 : 1

      leaning.style.transform = `perspective(420px) rotateY(${(x * TILT_DEG * 2 * share).toFixed(1)}deg) rotateX(${(-y * TILT_DEG * 1.6).toFixed(1)}deg) scale(${press})`
    }
  }

  const options = { passive: true } as const
  document.addEventListener('pointermove', lean, options)
  document.addEventListener('pointerdown', lean, options)
  document.addEventListener('pointerup', lean, options)
  document.documentElement.addEventListener('pointerleave', rest)

  return () => {
    rest()
    document.removeEventListener('pointermove', lean)
    document.removeEventListener('pointerdown', lean)
    document.removeEventListener('pointerup', lean)
    document.documentElement.removeEventListener('pointerleave', rest)
  }
}
