import { GLYPHS, type Pose, PROPS, type Rig, type RobotKind } from './rig'
import { ROBOT_VERTEX } from './robot-body'
import { ROBOT_FRAGMENT } from './robot-shader'

type Vec = readonly [number, number, number]
/** Row by row; uploaded untransposed, the shader reads it as its inverse, which is what a distance field wants. */
type Matrix = readonly number[]

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const size = (a: Vec) => Math.hypot(a[0], a[1], a[2])

const apply = (m: Matrix, v: Vec): Vec => [
  m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2],
  m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2],
  m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2]
]

const times = (a: Matrix, b: Matrix): Matrix =>
  Array.from({ length: 9 }, (_, i) => {
    const row = Math.floor(i / 3) * 3
    const column = i % 3

    return a[row]! * b[column]! + a[row + 1]! * b[column + 3]! + a[row + 2]! * b[column + 6]!
  })

/** Yaw turns him to the viewer's right, pitch looks down, roll tips to the right. */
function turned(yaw: number, pitch: number, roll: number): Matrix {
  const [cy, sy, cx, sx, cz, sz] = [yaw, pitch, -roll].flatMap(a => [Math.cos(a), Math.sin(a)]) as [
    number,
    number,
    number,
    number,
    number,
    number
  ]

  return times(times([cy, 0, sy, 0, 1, 0, -sy, 0, cy], [1, 0, 0, 0, cx, -sx, 0, sx, cx]), [
    cz,
    -sz,
    0,
    sz,
    cz,
    0,
    0,
    0,
    1
  ])
}

const ARM = 0.27

function elbowOf(shoulder: Vec, hand: Vec, side: number): Vec {
  const reach = sub(hand, shoulder)
  const length = Math.max(size(reach), 0.001)
  const along = scale(reach, 1 / length)
  const out: Vec = [side * 0.75, -0.45, -0.45]
  const bend = sub(out, scale(along, dot(out, along)))
  const lift = Math.sqrt(Math.max(0, ARM * ARM - (length * length) / 4))

  return add(add(shoulder, scale(reach, 0.5)), scale(bend, lift / Math.max(size(bend), 0.001)))
}

/** The pose as the places and turns the shader draws. */
export function solve(pose: Pose, kind: RobotKind, rig: Pick<Rig, 'prop' | 'propHand'>) {
  const drop = kind === 'drop'
  const over = turned(pose.spin, pose.flip, 0)
  const tip = turned(0, 0, pose.lean)
  const waist: Vec = [0, -0.35, 0]
  const heel: Vec = [0, -1.25, 0]
  const rootAt = add(sub(add([pose.x, pose.y, 0], waist), apply(over, waist)), apply(over, sub(heel, apply(tip, heel))))

  const body = turned(pose.bodyYaw, pose.bodyPitch, 0)
  const bodyAt: Vec = [0, -0.62 - pose.sit * 0.22, 0]
  const headAt = drop
    ? ([pose.headX, -0.22 + pose.headY, 0] as Vec)
    : add(add(bodyAt, apply(body, [0, 0.72, 0])), [pose.headX, pose.headY, 0])

  // The drop has no arms: his hands float beside him, and in front they stay below the face they would hide.
  const hand = (x: number, y: number, z: number): Vec => {
    const front = Math.min(1, Math.max(0, (z - 0.1) / 0.25))

    return drop ? [x * (1.62 - 0.5 * front), y + 0.36 - 0.64 * front, z + 0.2] : [x, y - pose.sit * 0.12, z]
  }

  const left = hand(pose.handLX, pose.handLY, pose.handLZ)
  const right = hand(pose.handRX, pose.handRY, pose.handRZ)
  const shoulderL = add(bodyAt, apply(body, [-0.32, 0.13, 0]))
  const shoulderR = add(bodyAt, apply(body, [0.32, 0.13, 0]))
  const hip = (side: number) => add(bodyAt, apply(body, [side * 0.15, -0.27, 0]))
  const foot = (x: number, y: number, z: number): Vec => [x * (1 + pose.sit * 0.35), -1.14 + y, z + pose.sit * 0.42]

  const between = scale(add(left, right), 0.5)
  const held = rig.propHand === 'left' ? left : right
  const inFront = rig.prop === 'laptop' || rig.prop === 'book' || rig.prop === 'letter'
  const propAt: Vec =
    rig.prop === 'laptop'
      ? [0, between[1] - 0.12, between[2] + 0.1]
      : inFront
        ? add(between, [0, 0.1, 0.13])
        : add(held, rig.prop === 'mug' ? [-0.03, 0.08, 0.12] : [0, 0.06, 0.1])

  return {
    arm: [shoulderL, elbowOf(shoulderL, left, -1), left, shoulderR, elbowOf(shoulderR, right, 1), right].flat(),
    body,
    bodyAt,
    head: turned(pose.headYaw, pose.headPitch, pose.headRoll),
    headAt,
    leg: [
      hip(-1),
      foot(pose.footLX, pose.footLY, pose.footLZ),
      hip(1),
      foot(pose.footRX, pose.footRY, pose.footRZ)
    ].flat(),
    prop: inFront ? turned(0, -pose.propTilt, 0) : turned(0, 0, pose.propTilt),
    propAt,
    root: times(over, tip),
    rootAt
  }
}

export interface RobotRenderer {
  dispose: () => void
  draw: (rig: Rig, time: number, light: readonly [number, number, number]) => void
  setKind: (kind: RobotKind) => void
}

function build(gl: WebGL2RenderingContext): null | WebGLProgram {
  const program = gl.createProgram()

  for (const [type, source] of [
    [gl.VERTEX_SHADER, ROBOT_VERTEX],
    [gl.FRAGMENT_SHADER, ROBOT_FRAGMENT]
  ] as const) {
    const shader = gl.createShader(type)

    if (!shader) {
      return null
    }

    gl.shaderSource(shader, source)
    gl.compileShader(shader)

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      console.error('[companion] shader', gl.getShaderInfoLog(shader))

      return null
    }

    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }

  gl.linkProgram(program)

  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null
}

/** Null without WebGL2, and then there is no companion: a still picture of one would be the lonely thing. */
export function createRobotRenderer(canvas: HTMLCanvasElement, first: RobotKind): null | RobotRenderer {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true })
  const program = gl && build(gl)

  if (!gl || !program) {
    return null
  }

  const vao = gl.createVertexArray()
  const places = new Map<string, null | WebGLUniformLocation>()
  const at = (name: string) => {
    if (!places.has(name)) {
      places.set(name, gl.getUniformLocation(program, `u_${name}`))
    }

    return places.get(name) ?? null
  }
  let kind = first

  return {
    dispose: () => {
      gl.deleteVertexArray(vao)
      gl.deleteProgram(program)
    },
    draw: (rig, time, light) => {
      const pose = rig.at
      const places = solve(pose, kind, rig)

      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.useProgram(program)
      gl.bindVertexArray(vao)
      gl.uniform2f(at('res'), canvas.width, canvas.height)
      gl.uniform1i(at('kind'), ['drop', 'bit', 'messenger'].indexOf(kind))
      gl.uniform1i(at('prop'), rig.propSize > 0.03 ? PROPS.indexOf(rig.prop) : 0)
      gl.uniform1i(at('glyph'), rig.glyphMix > 0.02 ? GLYPHS.indexOf(rig.glyph) : 0)

      for (const [name, value] of Object.entries({
        blush: Math.max(0, pose.blush),
        glow: Math.max(0, pose.glow),
        glyph_mix: rig.glyphMix,
        hat: Math.max(0, pose.hat),
        heat: Math.min(1, Math.max(0, pose.heat)),
        prop_size: Math.max(0.03, rig.propSize),
        soft: Math.max(0.006, 2.6 / canvas.height),
        squash: Math.min(1.35, Math.max(0.6, 1 + pose.squash)),
        time
      })) {
        gl.uniform1f(at(name), value)
      }

      for (const [name, value] of [
        ['root', places.root],
        ['head', places.head],
        ['body', places.body],
        ['prop_rot', places.prop]
      ] as const) {
        gl.uniformMatrix3fv(at(name), false, value)
      }

      for (const [name, value] of [
        ['root_at', places.rootAt],
        ['head_at', places.headAt],
        ['body_at', places.bodyAt],
        ['prop_at', places.propAt],
        ['light', light],
        ['eye', [pose.lookX, pose.lookY, pose.eyeSize]]
      ] as const) {
        gl.uniform3fv(at(name), value)
      }

      gl.uniform3fv(at('arm'), places.arm)
      gl.uniform3fv(at('leg'), places.leg)
      gl.uniform2f(at('ears'), pose.earL, pose.earR)
      gl.uniform2f(at('open'), Math.max(0, pose.openL), Math.max(0, pose.openR))
      gl.uniform4f(at('mood'), Math.min(1, Math.max(0, pose.smile)), pose.brow, pose.mouth, Math.max(0, pose.mouthOpen))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    setKind: next => {
      kind = next
    }
  }
}
