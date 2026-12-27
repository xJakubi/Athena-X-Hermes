import { eyesOf, type RabbitMotion, twitchOf, windOf } from './motion'
import { FRAGMENT, VERTEX } from './shader'
import { EAR, EYE, mirrored, type Point } from './shape'

/** The still drawing the shader reads. */
const SIDE = 512
/** The drawing fills this much of it, so a torn strip never runs out of the picture. */
const FILL = 0.92

export interface RabbitRenderer {
  dispose: () => void
  draw: (motion: RabbitMotion) => void
  resize: (side: number) => void
  setInk: (ink: string) => void
}

function drawing(): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIDE
  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  const half = SIDE / 2

  const fill = (shape: readonly Point[], color: string) => {
    context.fillStyle = color

    for (const side of [shape, mirrored(shape)]) {
      context.beginPath()
      side.forEach(([x, y]) => context.lineTo(half + x * FILL * half, half + y * FILL * half))
      context.fill()
    }
  }

  context.fillStyle = '#000'
  context.fillRect(0, 0, SIDE, SIDE)
  context.globalCompositeOperation = 'lighter'
  fill(EAR, '#f00')
  fill(EYE, '#0f0')
  context.filter = 'blur(14px)'
  // Twice: one blur alone is too faint to read as a glow.
  fill(EYE, '#00f')
  fill(EYE, '#00f')

  return canvas
}

/** Any color CSS knows, as the shader wants it. */
function rgbOf(ink: string): [number, number, number] {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })

  if (!context) {
    return [1, 1, 1]
  }

  context.fillStyle = ink
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data

  return [r! / 255, g! / 255, b! / 255]
}

/** Null where WebGL is missing; the flat mark under the canvas is the logo then. */
export function createRabbitRenderer(canvas: HTMLCanvasElement): null | RabbitRenderer {
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true })
  const still = gl && drawing()

  if (!gl || !still) {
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
    console.warn('[studio] logo shader', gl.getProgramInfoLog(program))

    return null
  }

  gl.useProgram(program)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, still)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  const at = (name: string) => gl.getUniformLocation(program, name)

  const uniforms = {
    eyes: at('u_eyes'),
    gust: at('u_gust'),
    ink: at('u_ink'),
    lod: at('u_lod'),
    size: at('u_size'),
    time: at('u_time'),
    twitch: at('u_twitch'),
    wind: at('u_wind')
  }

  return {
    dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
    draw: motion => {
      gl.uniform1f(uniforms.eyes, eyesOf(motion))
      gl.uniform2f(uniforms.gust, ...motion.gust)
      gl.uniform1f(uniforms.time, motion.clock)
      gl.uniform1f(uniforms.twitch, twitchOf(motion))
      gl.uniform1f(uniforms.wind, windOf(motion))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    resize: side => {
      canvas.width = canvas.height = side
      gl.viewport(0, 0, side, side)
      gl.uniform1f(uniforms.size, side)
      // One sharpness for the whole picture: at a tear the graphics card would guess a blurred one.
      gl.uniform1f(uniforms.lod, Math.max(0, Math.log2(SIDE / side) - 0.4))
    },
    setInk: ink => gl.uniform3f(uniforms.ink, ...rgbOf(ink))
  }
}
