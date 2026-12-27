/**
 * The companion's skeleton. A move only says where things should be; springs take them there, so one move can
 * break into another at any moment and the body carries its weight through the change.
 */

/** Which shell he wears. */
export const KINDS = ['drop', 'bit', 'messenger'] as const
export type RobotKind = (typeof KINDS)[number]

export const PROPS = ['none', 'laptop', 'lens', 'wrench', 'book', 'mug', 'brush', 'letter'] as const
export type RobotProp = (typeof PROPS)[number]

export const GLYPHS = ['none', 'hearts', 'question', 'alert', 'dots', 'crosses', 'code'] as const
export type RobotGlyph = (typeof GLYPHS)[number]

/** Lengths are in body units: he is about two tall and stands on -1.25. Angles are radians. */
export const REST = {
  x: 0,
  y: 0,
  lean: 0,
  flip: 0,
  spin: 0,
  squash: 0,
  sit: 0,
  bodyYaw: 0,
  bodyPitch: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  headX: 0,
  headY: 0,
  lookX: 0,
  lookY: 0,
  openL: 1,
  openR: 1,
  eyeSize: 1,
  smile: 0,
  brow: 0,
  mouth: 0,
  mouthOpen: 0,
  earL: 0,
  earR: 0,
  handLX: -0.5,
  handLY: -0.8,
  handLZ: 0.08,
  handRX: 0.5,
  handRY: -0.8,
  handRZ: 0.08,
  footLX: -0.17,
  footLY: 0,
  footLZ: 0,
  footRX: 0.17,
  footRY: 0,
  footRZ: 0,
  propTilt: 0,
  hat: 0,
  glow: 0.35,
  heat: 0,
  blush: 0
}

export type Pose = typeof REST
export type PoseKey = keyof Pose

export interface Frame {
  glyph?: RobotGlyph
  pose: Partial<Pose>
  prop?: RobotProp
  /** Which hand holds it; the laptop, book and letter are held in front of him instead. */
  propHand?: 'left' | 'right'
}

const KEYS = Object.keys(REST) as PoseKey[]

/** Stiffness and damping. Eyes snap, hands are quick, the trunk is heavy, ears wobble longest. */
function springOf(key: PoseKey): readonly [number, number] {
  if (key.startsWith('open') || key.startsWith('look')) {
    return [900, 46]
  }

  if (key.startsWith('hand') || key.startsWith('foot')) {
    return [260, 22]
  }

  if (key.startsWith('ear')) {
    return [150, 9]
  }

  if (key === 'flip' || key === 'spin' || key === 'y') {
    return [420, 36]
  }

  if (key === 'squash' || key === 'hat') {
    return [300, 15]
  }

  if (key === 'heat' || key === 'blush' || key === 'glow') {
    return [40, 12]
  }

  return [130, 17]
}

const SPRINGS = Object.fromEntries(KEYS.map(key => [key, springOf(key)])) as Record<PoseKey, readonly [number, number]>

export interface Rig {
  at: Pose
  glyph: RobotGlyph
  glyphMix: number
  prop: RobotProp
  propHand: 'left' | 'right'
  propSize: number
  speed: Pose
}

export const createRig = (): Rig => ({
  at: { ...REST },
  glyph: 'none',
  glyphMix: 0,
  prop: 'none',
  propHand: 'right',
  propSize: 0,
  speed: Object.fromEntries(KEYS.map(key => [key, 0])) as Pose
})

const approach = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt)

export function stepRig(
  rig: Rig,
  { glyph = 'none', pose, prop = 'none', propHand = 'right' }: Frame,
  dt: number
): void {
  const step = Math.min(dt, 0.05) / 3

  for (let pass = 0; pass < 3; pass += 1) {
    // Weight: rising stretches him and presses the ears down, landing squashes him and throws them up.
    const drift = rig.speed.y * 0.05

    for (const key of KEYS) {
      const [stiffness, damping] = SPRINGS[key]
      let target = pose[key] ?? REST[key]

      if (key === 'squash') {
        target += Math.max(-0.12, Math.min(0.16, drift))
      } else if (key === 'earL' || key === 'earR') {
        target -= drift * 2.4 + rig.speed.headPitch * 0.05
      }

      rig.speed[key] += ((target - rig.at[key]) * stiffness - rig.speed[key] * damping) * step
      rig.at[key] += rig.speed[key] * step
    }
  }

  // A finished somersault is upright again: drop the full turn instead of unwinding it.
  for (const key of ['flip', 'spin'] as const) {
    if ((pose[key] ?? 0) === 0 && Math.abs(rig.at[key]) > Math.PI) {
      rig.at[key] -= Math.sign(rig.at[key]) * Math.PI * 2
    }
  }

  // A tool shrinks away before the next one appears in the hand.
  const swapping = rig.prop !== prop
  rig.propSize = approach(rig.propSize, swapping || prop === 'none' ? 0 : 1, swapping ? 26 : 13, dt)

  if (swapping && rig.propSize < 0.05) {
    rig.prop = prop
    rig.propHand = propHand
  }

  rig.glyphMix = approach(rig.glyphMix, glyph === rig.glyph && glyph !== 'none' ? 1 : 0, 18, dt)

  if (glyph !== rig.glyph && rig.glyphMix < 0.06) {
    rig.glyph = glyph
  }
}
