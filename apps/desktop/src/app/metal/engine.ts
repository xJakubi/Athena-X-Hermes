import { DEEP, FLAT, MAX_BALLS, MAX_SHAPES, MAX_WAVES, VERTEX } from './shaders'
import type { Shape } from './shapes'

/**
 * Liquid metal for the whole app. One graphics context draws every surface and copies the result into that surface's
 * own canvas: browsers allow only a few contexts, and this way there can be hundreds of surfaces. A surface that says
 * nothing moves is left alone until it is woken, so metal at rest costs nothing.
 */

export type Rgb = readonly [number, number, number]
export type Rgba = readonly [number, number, number, number]

/** The one accent light of the app, #6ea8ff as the shader sees it. */
export const ICE: Rgb = [0.43, 0.66, 1]
export const EMBER: Rgb = [1, 0.42, 0.36]
const FACE: Rgba = [0.063, 0.063, 0.071, 1]

export interface Wave {
  age: number
  amp: number
  x: number
}

export interface DrawOptions {
  alpha?: number
  /** x, y, width, height nothing is drawn outside of. */
  clip?: readonly [number, number, number, number]
  /** The dark window inside a thin rim. */
  face?: Rgba
  halo?: number
  ice?: Rgb
  liquid?: number
  pad?: number
  scale?: number
  waves?: readonly Wave[]
}

export interface DropOptions {
  alpha?: number
  beat?: number
  k?: number
  look?: readonly [number, number]
  rough?: number
}

/** `ratio`: pixels of the canvas for one unit of the drawing. */
type Stroke = (context: CanvasRenderingContext2D, ratio: number) => void

export interface Paint {
  /** Seconds since this surface was last painted; Infinity when motion is off, which springs read as "be there". */
  dt: number
  height: number
  time: number
  width: number
  /** Shapes of one call melt together; later calls lie on top. */
  draw: (shapes: readonly Shape[], options?: DrawOptions) => void
  /** Balls in a room of their own, as [x, y, z, radius] from about -1 to 1. */
  drops: (area: readonly [number, number, number, number], balls: readonly Rgba[], options?: DropOptions) => void
  /** Draws over the metal of this frame with the ordinary canvas tools. */
  ink: (stroke: Stroke) => void
}

/** Paints one frame and says whether something still moves. */
export type Painter = (paint: Paint) => boolean

export interface Surface {
  dispose: () => void
  setPainter: (painter: Painter) => void
  setStill: (still: boolean) => void
  wake: () => void
}

interface Program {
  at: Record<string, null | WebGLUniformLocation>
  program: WebGLProgram
}

interface Device {
  canvas: OffscreenCanvas
  deep: Program
  flat: Program
  gl: WebGL2RenderingContext
}

interface Entry {
  awake: boolean
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
  height: number
  last: number
  pad: number
  painter: Painter
  ratio: number
  seen: boolean
  still: boolean
  width: number
}

const MAX_RATIO = 2
const GROW = 256
const LONGEST_FRAME_S = 0.05
/** Over how many of the last pixels around a host a glow runs out. */
const FADE = 14

const entries = new Map<Element, Entry>()
let device: Device | null | undefined
let handle = 0

function compile(gl: WebGL2RenderingContext, fragment: string): Program {
  const program = gl.createProgram()

  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment]
  ] as const) {
    const shader = gl.createShader(type)

    if (!shader) {
      throw new Error('metal: no shader')
    }

    gl.shaderSource(shader, source)
    gl.compileShader(shader)

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`metal: ${gl.getShaderInfoLog(shader)}`)
    }

    gl.attachShader(program, shader)
  }

  gl.linkProgram(program)

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`metal: ${gl.getProgramInfoLog(program)}`)
  }

  const at: Program['at'] = {}

  for (let index = 0; index < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); index += 1) {
    const name = gl.getActiveUniform(program, index)?.name.replace('[0]', '') ?? ''
    at[name] = gl.getUniformLocation(program, name)
  }

  return { at, program }
}

function openDevice(): Device | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null
  }

  const canvas = new OffscreenCanvas(GROW, GROW)
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true })

  if (!gl) {
    return null
  }

  // The graphics driver can take the context away (sleep, driver update). The next frame opens a new one.
  canvas.addEventListener('webglcontextlost', () => {
    device = undefined
    window.setTimeout(wakeAll, 400)
  })

  try {
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    return { canvas, deep: compile(gl, DEEP), flat: compile(gl, FLAT), gl }
  } catch (error) {
    console.error(error)

    return null
  }
}

function getDevice(): Device | null {
  if (device === undefined) {
    device = openDevice()
  }

  return device
}

/** False where there is no WebGL: the caller keeps its plain look. */
export const metalWorks = (): boolean => getDevice() !== null

const shapesA = new Float32Array(MAX_SHAPES * 4)
const shapesB = new Float32Array(MAX_SHAPES * 4)
const shapesC = new Float32Array(MAX_SHAPES * 4)
const wavesW = new Float32Array(MAX_WAVES * 4)
const ballsB = new Float32Array(MAX_BALLS * 4)

/** The part of the host a call touches, as left, top, right, bottom. */
export function boundsOf(shapes: readonly Shape[], pad: number): [number, number, number, number] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]

  for (const { a, b, bounds, c } of shapes) {
    const thick = Math.max(b[0], c[1])
    const [left, top, right, bottom] = bounds
      ? [a[0] - bounds[0], a[1] - bounds[1], a[0] + bounds[0], a[1] + bounds[1]]
      : [
          Math.min(a[0], a[2]) - thick,
          Math.min(a[1], a[3]) - thick,
          Math.max(a[0], a[2]) + thick,
          Math.max(a[1], a[3]) + thick
        ]

    x0 = Math.min(x0, left)
    y0 = Math.min(y0, top)
    x1 = Math.max(x1, right)
    y1 = Math.max(y1, bottom)
  }

  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad]
}

function createPaint({ canvas, deep, flat, gl }: Device, entry: Entry, time: number, dt: number) {
  const { height, pad, ratio, width } = entry
  const full: [number, number] = [width + pad * 2, height + pad * 2]
  const strokes: Stroke[] = []

  const clipTo = (clip: DrawOptions['clip']) => {
    if (!clip) {
      gl.scissor(0, canvas.height - entry.canvas.height, entry.canvas.width, entry.canvas.height)

      return
    }

    const [x, y, w, h] = clip
    gl.scissor(
      Math.round((x + pad) * ratio),
      Math.round(canvas.height - (y + pad + h) * ratio),
      Math.max(0, Math.round(w * ratio)),
      Math.max(0, Math.round(h * ratio))
    )
  }

  const start = ({ at, program }: Program, quad: readonly [number, number, number, number]) => {
    gl.useProgram(program)
    gl.uniform4f(at.u_quad!, ...quad)
    gl.uniform2f(at.u_size!, ...full)
    gl.uniform1f(at.u_pad!, pad)
    gl.uniform1f(at.u_px!, 1 / ratio)
    gl.uniform1f(at.u_time!, time % 1000)

    return at
  }

  const paint: Paint = {
    draw: (shapes, options = {}) => {
      const shown = shapes.slice(0, MAX_SHAPES)
      const [left, top, right, bottom] = boundsOf(shown, options.pad ?? 42)
      const quad = [
        Math.max(-pad, left),
        Math.max(-pad, top),
        Math.min(width + pad, right),
        Math.min(height + pad, bottom)
      ] as const

      if (!shown.length || quad[2] <= quad[0] || quad[3] <= quad[1]) {
        return
      }

      shown.forEach((shape, index) => {
        shapesA.set(shape.a, index * 4)
        shapesB.set(shape.b, index * 4)
        shapesC.set(shape.c, index * 4)
      })
      wavesW.fill(0)
      options.waves?.slice(-MAX_WAVES).forEach((wave, index) => wavesW.set([wave.x, wave.age, wave.amp, 0], index * 4))

      const at = start(flat, quad)
      clipTo(options.clip)
      gl.uniform1f(at.u_liquid!, options.liquid ?? 0)
      gl.uniform1f(at.u_scale!, options.scale ?? 1)
      gl.uniform1f(at.u_halo!, options.halo ?? 1)
      gl.uniform4f(at.u_edge!, -pad, -pad, width + pad, height + pad)
      gl.uniform1f(at.u_fade!, Math.min(pad, FADE))
      gl.uniform1f(at.u_alpha!, options.alpha ?? 1)
      gl.uniform1i(at.u_n!, shown.length)
      gl.uniform4fv(at.u_a!, shapesA)
      gl.uniform4fv(at.u_b!, shapesB)
      gl.uniform4fv(at.u_c!, shapesC)
      gl.uniform4fv(at.u_wave!, wavesW)
      gl.uniform4f(at.u_face!, ...(options.face ?? FACE))
      gl.uniform3f(at.u_ice!, ...(options.ice ?? ICE))
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
    drops: ([x, y, w, h], balls, options = {}) => {
      if (w < 4 || h < 4) {
        return
      }

      const shown = balls.slice(0, MAX_BALLS)
      ballsB.fill(0)
      shown.forEach((each, index) => ballsB.set(each, index * 4))

      const at = start(deep, [x, y, x + w, y + h])
      clipTo(undefined)
      gl.uniform1i(at.u_n!, shown.length)
      gl.uniform4fv(at.u_ball!, ballsB)
      gl.uniform1f(at.u_k!, options.k ?? 0.4)
      gl.uniform1f(at.u_spike!, 0)
      gl.uniform1f(at.u_rough!, options.rough ?? 0)
      gl.uniform1f(at.u_alpha!, options.alpha ?? 1)
      gl.uniform1f(at.u_beat!, options.beat ?? 0)
      gl.uniform3f(at.u_ice!, ...ICE)
      gl.uniform2f(at.u_look!, ...(options.look ?? [0, 0]))
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
    dt,
    height,
    ink: stroke => void strokes.push(stroke),
    time,
    width
  }

  return { paint, strokes }
}

function render(entry: Entry, now: number): void {
  const found = getDevice()

  if (!found) {
    entry.awake = false

    return
  }

  const { canvas, gl } = found
  const { context } = entry
  const w = Math.max(1, Math.round((entry.width + entry.pad * 2) * entry.ratio))
  const h = Math.max(1, Math.round((entry.height + entry.pad * 2) * entry.ratio))

  if (entry.canvas.width !== w || entry.canvas.height !== h) {
    entry.canvas.width = w
    entry.canvas.height = h
  }

  if (w > canvas.width || h > canvas.height) {
    canvas.width = Math.max(canvas.width, Math.ceil(w / GROW) * GROW)
    canvas.height = Math.max(canvas.height, Math.ceil(h / GROW) * GROW)
  }

  // The surface is drawn into the top left corner of the shared canvas.
  gl.enable(gl.SCISSOR_TEST)
  gl.viewport(0, canvas.height - h, w, h)
  gl.scissor(0, canvas.height - h, w, h)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)

  const dt = entry.still ? Infinity : entry.last ? Math.min(LONGEST_FRAME_S, now - entry.last) : 1 / 60
  const { paint, strokes } = createPaint(found, entry, entry.still ? 1 : now, dt)

  entry.last = now
  entry.awake = entry.painter(paint) && !entry.still
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, w, h)
  context.drawImage(canvas, 0, 0, w, h, 0, 0, w, h)

  for (const stroke of strokes) {
    context.setTransform(entry.ratio, 0, 0, entry.ratio, entry.pad * entry.ratio, entry.pad * entry.ratio)
    context.save()
    stroke(context, entry.ratio)
    context.restore()
  }

  if (!entry.awake) {
    entry.last = 0
  }
}

const due = (entry: Entry) => entry.awake && entry.seen && entry.width > 0 && entry.height > 0

function schedule(): void {
  handle ||= requestAnimationFrame(milliseconds => {
    handle = 0

    for (const [element, entry] of entries) {
      if (due(entry)) {
        try {
          render(entry, milliseconds / 1000)
        } catch (error) {
          // One broken painter must not stop the metal everywhere else.
          console.error(error)
          entries.delete(element)
        }
      }
    }

    if ([...entries.values()].some(due)) {
      schedule()
    }
  })
}

function wake(entry: Entry): void {
  entry.awake = true

  if (due(entry)) {
    schedule()
  }
}

export function wakeAll(): void {
  for (const entry of entries.values()) {
    wake(entry)
  }
}

/** One picture of metal at double resolution, for what there are hundreds of: buttons, menus, cards. */
export function stampMetal(width: number, height: number, painter: Painter): null | string {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')

  if (!context || !metalWorks()) {
    return null
  }

  render(
    {
      awake: true,
      canvas,
      context,
      height,
      last: 0,
      pad: 0,
      painter,
      ratio: MAX_RATIO,
      seen: true,
      still: true,
      width
    },
    1
  )

  return canvas.toDataURL('image/png')
}

let sizes: ResizeObserver | undefined
let sights: IntersectionObserver | undefined

function observe(canvas: HTMLCanvasElement): void {
  sizes ??= new ResizeObserver(changes => {
    for (const { target } of changes) {
      const entry = entries.get(target)

      if (entry) {
        entry.width = Math.max(0, entry.canvas.clientWidth - entry.pad * 2)
        entry.height = Math.max(0, entry.canvas.clientHeight - entry.pad * 2)
        entry.ratio = Math.min(MAX_RATIO, window.devicePixelRatio || 1)
        wake(entry)
      }
    }
  })
  sights ??= new IntersectionObserver(changes => {
    for (const { isIntersecting, target } of changes) {
      const entry = entries.get(target)

      if (entry) {
        entry.seen = isIntersecting
        wake(entry)
      }
    }
  })
  sizes.observe(canvas)
  sights.observe(canvas)
}

/** Makes a canvas a metal surface. The canvas reaches `pad` pixels past its host, for glow and overshoot. */
export function createSurface(
  canvas: HTMLCanvasElement,
  painter: Painter,
  pad: number,
  still: boolean
): null | Surface {
  const context = canvas.getContext('2d')

  if (!context || !metalWorks()) {
    return null
  }

  const entry: Entry = {
    awake: true,
    canvas,
    context,
    height: 0,
    last: 0,
    pad,
    painter,
    ratio: 1,
    seen: false,
    still,
    width: 0
  }

  entries.set(canvas, entry)
  observe(canvas)

  return {
    dispose: () => {
      entries.delete(canvas)
      sizes?.unobserve(canvas)
      sights?.unobserve(canvas)
    },
    setPainter: next => {
      entry.painter = next
      wake(entry)
    },
    setStill: next => {
      entry.still = next
      wake(entry)
    },
    wake: () => wake(entry)
  }
}
