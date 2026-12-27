import { createBudgetedLoop } from '@/lib/budgeted-loop'

import { Frost } from './frost'
import { FRAGMENT, VERTEX } from './frost-shader'
import { FLOOR, type Layer } from './layers'

/** Draws frosted panes. One graphics context serves all of them; each pane keeps its own two pictures. */

interface Device {
  at: Record<string, null | WebGLUniformLocation>
  canvas: OffscreenCanvas
  gl: WebGL2RenderingContext
}

export interface Pane {
  /** Null: something arrived that cannot be drawn. The glass then turns see-through at the end. */
  arrive: (layer: Layer | null, last: boolean) => void
  dispose: () => void
}

const MAX_RATIO = 2
const LONGEST_FRAME_S = 0.05
/** How long a glass without a canvas is kept. */
export const KEEP_MS = 2000

let device: Device | null | undefined

function openDevice(): Device | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null
  }

  const canvas = new OffscreenCanvas(64, 64)
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true })

  if (!gl) {
    return null
  }

  const program = gl.createProgram()

  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT]
  ] as const) {
    const shader = gl.createShader(type)

    if (!shader) {
      return null
    }

    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }

  gl.linkProgram(program)

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(`frost: ${gl.getProgramInfoLog(program)}`)

    return null
  }

  const at: Device['at'] = {}

  for (let index = 0; index < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); index += 1) {
    const name = gl.getActiveUniform(program, index)?.name ?? ''
    at[name] = gl.getUniformLocation(program, name)
  }

  gl.useProgram(program)

  // The graphics driver can take the context away (sleep, driver update). The next frame opens a new one.
  canvas.addEventListener('webglcontextlost', () => {
    device = undefined
  })

  return { at, canvas, gl }
}

const getDevice = (): Device | null => (device === undefined ? (device = openDevice()) : device)

function upload(
  { gl }: Device,
  layer: Layer | null,
  width: number,
  height: number,
  ratio: number
): null | WebGLTexture {
  const ground = new OffscreenCanvas(layer ? width : 1, layer ? height : 1)
  const context = ground.getContext('2d')

  if (!context) {
    return null
  }

  context.fillStyle = FLOOR
  context.fillRect(0, 0, ground.width, ground.height)
  context.imageSmoothingQuality = 'high'
  layer?.(context, width, height, ratio)

  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ground)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  return texture
}

/**
 * One frosted glass: how far it has come and what lies behind it. It outlives the canvas it is drawn on, because a chat
 * may build a message anew while its glass clears; the new canvas then goes on where the old one was.
 */
export class Glass {
  /** Something behind it cannot be drawn: it turns see-through at the end instead. */
  bare = false
  readonly frost = new Frost()
  /** The picture before the newest one, and the newest. */
  layers: readonly [Layer | null, Layer | null] = [null, null]
  textures: (null | WebGLTexture)[] = []
  /** Canvases drawing it now. */
  users = 0
  /** What the textures were made for; anything else means they are out of date. */
  private made: { device: Device; height: number; layers: Glass['layers']; width: number } | null = null

  arrive(layer: Layer | null, last: boolean): void {
    if (this.frost.arrive(last)) {
      this.layers = [this.layers[1], layer]
      this.bare = layer === null
    } else if (last) {
      // The same picture on a page built anew: only its place may be another.
      this.layers = [this.layers[0], layer]
    }
  }

  prepare(device: Device, width: number, height: number, ratio: number): void {
    const { layers, made } = this

    if (made?.device === device && made.layers === layers && made.width === width && made.height === height) {
      return
    }

    this.free()

    try {
      this.textures = layers.map(layer => upload(device, layer, width, height, ratio))
    } catch {
      // A picture from another server may be shown but not read.
      this.bare = true
      this.textures = layers.map(() => upload(device, null, width, height, ratio))
    }

    this.made = { device, height, layers, width }
  }

  free(): void {
    this.textures.forEach(texture => this.made?.device.gl.deleteTexture(texture))
    this.textures = []
    this.made = null
  }
}

/** Runs a glass on a canvas. Null where there is no WebGL: the caller shows the picture without it. */
export function createPane(canvas: HTMLCanvasElement, glass: Glass, still: boolean, onOver: () => void): null | Pane {
  const context = getDevice() && canvas.getContext('2d')

  if (!context) {
    return null
  }

  const { frost } = glass
  let ratio = 1
  let last = 0
  let seen = true
  let told = false
  let pointer: readonly [number, number] = [0, 0]
  glass.users += 1

  const draw = () => {
    const now = getDevice()
    const { height, width } = canvas

    if (!now || !width || !height || !seen) {
      return
    }

    const { at, canvas: sheet, gl } = now

    if (sheet.width < width || sheet.height < height) {
      sheet.width = Math.max(sheet.width, width)
      sheet.height = Math.max(sheet.height, height)
    }

    glass.prepare(now, width, height, ratio)
    gl.viewport(0, sheet.height - height, width, height)

    for (const [index, name] of ['u_old', 'u_new'].entries()) {
      gl.activeTexture(gl.TEXTURE0 + index)
      gl.bindTexture(gl.TEXTURE_2D, glass.textures[index] ?? null)
      gl.uniform1i(at[name] ?? null, index)
    }

    gl.uniform2f(at.u_size ?? null, width / ratio, height / ratio)
    gl.uniform3f(at.u_ptr ?? null, pointer[0], pointer[1], frost.touch.value)
    gl.uniform1f(at.u_time ?? null, frost.time)
    gl.uniform1f(at.u_was ?? null, frost.was)
    gl.uniform1f(at.u_turn ?? null, frost.turn)
    gl.uniform1f(at.u_clear ?? null, frost.clear)
    gl.uniform1f(at.u_open ?? null, frost.open.value)
    gl.uniform1f(at.u_bare ?? null, glass.bare ? 1 : 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    context.globalCompositeOperation = 'copy'
    context.drawImage(sheet, 0, 0, width, height, 0, 0, width, height)
  }

  const settle = () => {
    if (frost.over && !told) {
      told = true
      onOver()
    }
  }

  const loop = createBudgetedLoop(
    now => {
      const dt = last ? Math.min(LONGEST_FRAME_S, (now - last) / 1000) : 0
      last = now
      frost.step(still ? 0 : dt)
      draw()
      settle()
    },
    // As fast as the screen; asleep when out of view, over, or without motion.
    { fps: 1000, idleWhen: () => still || told || !seen }
  )

  const sizes = new ResizeObserver(([entry]) => {
    const real = window.devicePixelRatio || 1
    const exact = entry?.devicePixelContentBoxSize?.[0]
    // Whole device pixels, also where Windows scales by 125 or 150 percent.
    const pixels = (box: number | undefined, plain: number) => (box && Math.abs(box - plain) < 2 ? box : plain)
    ratio = Math.min(MAX_RATIO, real)
    const width = Math.round((pixels(exact?.inlineSize, canvas.clientWidth * real) * ratio) / real)
    const height = Math.round((pixels(exact?.blockSize, canvas.clientHeight * real) * ratio) / real)

    if (width && height && (width !== canvas.width || height !== canvas.height)) {
      canvas.width = width
      canvas.height = height
      draw()
    }
  })

  const views = new IntersectionObserver(([entry]) => {
    seen = entry?.isIntersecting ?? true

    if (seen) {
      last = 0
      loop.wake()
    } else if (frost.finished) {
      // Nobody watches it clear: it is simply there on the way back.
      frost.step(Infinity)
      settle()
    }
  })

  const host = canvas.parentElement?.parentElement

  const onMove = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect()
    pointer = [event.clientX - box.left, event.clientY - box.top]
    frost.touch.to = 1
  }

  const onLeave = () => {
    frost.touch.to = 0
  }

  sizes.observe(canvas, { box: 'device-pixel-content-box' })
  views.observe(canvas)
  host?.addEventListener('pointermove', onMove)
  host?.addEventListener('pointerleave', onLeave)

  return {
    arrive: (layer, isLast) => {
      glass.arrive(layer, isLast)

      if (still || !seen) {
        frost.step(Infinity)
        draw()
        settle()
      }
    },
    dispose: () => {
      loop.dispose()
      sizes.disconnect()
      views.disconnect()
      host?.removeEventListener('pointermove', onMove)
      host?.removeEventListener('pointerleave', onLeave)
      glass.users -= 1
      // Its next canvas, if there is one, comes within a moment.
      window.setTimeout(() => glass.users === 0 && glass.free(), KEEP_MS)
    }
  }
}
