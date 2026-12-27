import { beat, CALM_MOVES, during, hop, type Move, pick, ramp, SOCIAL_MOVES } from './moves-calm'
import { TRAVEL_MOVES } from './moves-travel'

/** At work: each one is a kind of tool, so a glance says what the agent is doing. */
const work: Record<string, Move> = {
  think: {
    frame: t => ({
      glyph: t % 7 > 4.8 ? 'dots' : 'none',
      pose: {
        brow: 0.12,
        earL: 0.2,
        earR: 0.35 + beat(t, 0.3) * 0.2,
        footLY: Math.max(0, beat(t, 1.1)) * 0.05,
        glow: 0.55 + 0.2 * beat(t, 0.5),
        handLX: 0.05,
        handLY: -0.72,
        handLZ: 0.36,
        handRX: 0.2,
        handRY: -0.34,
        handRZ: 0.5,
        headPitch: -0.1,
        headRoll: -0.13,
        headYaw: 0.16 + 0.1 * beat(t, 0.14),
        lookX: 0.5 + 0.3 * beat(t, 0.14),
        lookY: 0.75
      }
    })
  },
  type: {
    frame: t => {
      const burst = beat(t, 0.23) > -0.75
      const glance = t % 8 > 6.9

      return {
        glyph: t % 11 > 7 && t % 11 < 10 ? 'code' : 'none',
        pose: {
          brow: 0.18,
          earL: 0.15 + beat(t, 3.1) * 0.05,
          earR: 0.15 - beat(t, 3.1) * 0.05,
          glow: 0.8,
          handLX: -0.16 + beat(t, 1.3) * 0.05,
          handLY: -0.7 + pick(burst, Math.max(0, beat(t, 5.2)) * 0.07),
          handLZ: 0.42,
          handRX: 0.16 + beat(t, 1.1) * 0.05,
          handRY: -0.7 + pick(burst, Math.max(0, beat(t, 5.2, 0.5)) * 0.07),
          handRZ: 0.42,
          headPitch: glance ? -0.05 : 0.24,
          headYaw: beat(t, 0.35) * 0.07,
          lookX: beat(t, 0.9) * 0.4,
          lookY: glance ? 0.2 : -0.75,
          sit: 1
        },
        prop: 'laptop'
      }
    }
  },
  read: {
    frame: t => {
      const page = t % 4
      const turning = during(page, 3.2, 3.8, 0.15)

      return {
        pose: {
          earL: 0.1,
          earR: 0.1 + turning * 0.3,
          handLX: -0.36,
          handLY: -0.58,
          handLZ: 0.46,
          handRX: 0.36 - turning * 0.5,
          handRY: -0.58 + turning * 0.12,
          handRZ: 0.46 + turning * 0.14,
          headPitch: 0.24,
          headYaw: ((page % 1) - 0.5) * 0.16,
          lookX: (page % 1) * 1.5 - 0.75,
          lookY: -0.55 - page * 0.1,
          openL: 0.8,
          openR: 0.8,
          propTilt: 0.3
        },
        prop: 'book'
      }
    }
  },
  search: {
    frame: t => {
      const x = beat(t, 0.27)

      return {
        pose: {
          bodyPitch: 0.1,
          bodyYaw: x * 0.25,
          brow: 0.1,
          earL: 0.45,
          earR: 0.45,
          footLY: Math.max(0, beat(t, 0.54)) * 0.05,
          footRY: Math.max(0, -beat(t, 0.54)) * 0.05,
          handRX: 0.24 + x * 0.24,
          handRY: -0.36 + beat(t, 0.54) * 0.05,
          handRZ: 0.66,
          headPitch: 0.08,
          headYaw: x * 0.4,
          lean: x * 0.06,
          lookX: x * 0.7,
          lookY: -0.1,
          openL: 0.35,
          openR: 1.2,
          propTilt: -0.1,
          x: x * 0.12
        },
        prop: 'lens'
      }
    }
  },
  build: {
    frame: t => {
      const strike = Math.max(0, beat(t, 1.5)) ** 2

      return {
        pose: {
          bodyPitch: 0.12,
          brow: 0.45,
          earL: -0.2 + strike * 0.4,
          earR: -0.2 + strike * 0.4,
          glow: 0.5 + strike * 0.4,
          handLX: -0.22,
          handLY: -0.86,
          handLZ: 0.42,
          handRX: 0.42 - strike * 0.12,
          handRY: -0.82 + strike * 0.42,
          handRZ: 0.42,
          hat: 1,
          headPitch: 0.2 - strike * 0.08,
          lookX: 0.2,
          lookY: -0.8,
          mouth: 0.3,
          propTilt: 0.5 - strike * 1.3,
          squash: -0.05 * (1 - strike)
        },
        prop: 'wrench'
      }
    },
    puffs: [{ at: [0.2, -0.72], count: 3, every: 1 / 1.5, from: 0.62, kind: 'spark' }]
  },
  paint: {
    frame: t => {
      const judging = during(t % 6, 4.2, 5.8, 0.3)

      return {
        pose: {
          earL: 0.3,
          earR: 0.3,
          handRX: 0.34 + beat(t, 0.9) * 0.2 * (1 - judging),
          handRY: -0.26 + beat(t, 0.45) * 0.18,
          handRZ: 0.55 - judging * 0.1,
          headRoll: judging * -0.2,
          headYaw: beat(t, 0.9) * 0.1,
          lean: judging * 0.09,
          lookX: 0.2 + beat(t, 0.9) * 0.5,
          mouth: 0.5,
          openL: 1 - judging * 0.8,
          propTilt: -0.4 + beat(t, 0.9) * 0.2,
          smile: 0.25
        },
        prop: 'brush'
      }
    },
    puffs: [{ at: [0.5, 0.1], every: 0.5, from: 0.3, kind: 'drop' }]
  },
  conduct: {
    frame: t => ({
      pose: {
        bodyYaw: beat(t, 0.4) * 0.16,
        earL: 0.7,
        earR: 0.7,
        glow: 0.9,
        handLX: -0.62 + beat(t, 0.8) * 0.12,
        handLY: -0.2 + beat(t, 0.8, 0.25) * 0.24,
        handLZ: 0.3,
        handRX: 0.62 + beat(t, 0.8, 0.5) * 0.12,
        handRY: -0.2 + beat(t, 0.8, 0.75) * 0.24,
        handRZ: 0.3,
        headYaw: beat(t, 0.4) * 0.35,
        lookX: beat(t, 0.4),
        lookY: 0.3,
        mouth: 0.6,
        smile: 0.3,
        y: Math.max(0, beat(t, 0.8)) * 0.04
      }
    }),
    puffs: [{ at: [0, 0.2], every: 0.8, kind: 'drop' }]
  }
}

/** How it went, and how he feels about it. */
const feelings: Record<string, Move> = {
  nod: {
    frame: t => ({
      pose: { headPitch: during(t, 0, 0.8, 0.15) * (0.12 + beat(t, 2.6) * 0.13), mouth: 0.8, smile: 0.9 }
    }),
    seconds: 0.9
  },
  deliver: {
    frame: t => {
      const out = during(t, 0.45, 2.9, 0.3)

      return {
        pose: {
          earL: out * 0.8,
          earR: out * 0.8,
          handLX: -0.5 + out * 0.24,
          handLY: -0.8 + out * 0.38,
          handLZ: 0.08 + out * 0.5,
          handRX: 0.5 - out * 0.24,
          handRY: -0.8 + out * 0.38,
          handRZ: 0.08 + out * 0.5,
          headRoll: out * 0.1,
          mouth: 1,
          smile: ramp(t, 0.5, 0.9),
          y: hop(t, 0.35, 0.42, 0.24) + hop(t, 0.8, 0.3, 0.1)
        },
        prop: t > 0.35 && t < 2.9 ? 'letter' : 'none'
      }
    },
    puffs: [{ at: [0, -0.1], count: 6, from: 0.75, kind: 'star' }],
    seconds: 3.1
  },
  flip: {
    frame: t => {
      const crouch = during(t, 0, 0.42, 0.18) + during(t, 1.02, 1.3, 0.1)
      const cheer = ramp(t, 1.25, 1.5) - ramp(t, 2.4, 2.7)

      return {
        pose: {
          earL: cheer * 0.9,
          earR: cheer * 0.9,
          flip: t < 1.3 ? -Math.PI * 2 * ramp(t, 0.42, 1.04) : 0,
          handLX: -0.5 - cheer * 0.14,
          handLY: -0.8 + cheer * 1.05,
          handRX: 0.5 + cheer * 0.14,
          handRY: -0.8 + cheer * 1.05,
          mouth: 1,
          mouthOpen: cheer * 0.5,
          smile: cheer,
          squash: -crouch * 0.24,
          y: hop(t, 0.38, 0.68, 0.62) + hop(t, 1.5, 0.3, 0.12) + hop(t, 1.85, 0.3, 0.12)
        }
      }
    },
    puffs: [{ at: [0, 0.5], count: 10, from: 1.25, kind: 'star' }],
    seconds: 2.8
  },
  fail: {
    frame: t => {
      const down = 1 - ramp(t, 2.7, 3.3)

      return {
        glyph: t < 1.9 ? 'crosses' : 'none',
        pose: {
          brow: -0.9 * down,
          earL: -1 * down,
          earR: -0.8 * down,
          glow: 0.15 + 0.3 * Math.max(0, beat(t, 7)) * during(t, 0, 0.9),
          handLY: -0.92,
          handRY: -0.92,
          headPitch: 0.3 * down,
          headRoll: during(t, 2.7, 3.4, 0.1) * beat(t, 6) * 0.16,
          mouth: -0.8 * down,
          squash: -0.13 * down,
          x: during(t, 0, 0.45, 0.05) * beat(t, 14) * 0.04
        }
      }
    },
    puffs: [
      { at: [0.1, 0.62], count: 8, kind: 'spark' },
      { at: [0.1, 0.66], count: 1, every: 0.45, from: 0.3, kind: 'steam' }
    ],
    seconds: 3.5
  },
  mad: {
    frame: t => {
      const on = during(t, 0, 3, 0.25)
      const stomp = beat(t, 2.6)

      return {
        pose: {
          brow: on,
          earL: -0.7 * on + beat(t, 11) * 0.12 * on,
          earR: -0.7 * on - beat(t, 11) * 0.12 * on,
          footLY: Math.max(0, stomp) * 0.17 * on,
          footRY: Math.max(0, -stomp) * 0.17 * on,
          glow: 0.35 + 0.5 * on,
          handLX: -0.48,
          handLY: -0.8 + on * (0.3 + beat(t, 6) * 0.06),
          handLZ: 0.3 * on,
          handRX: 0.48,
          handRY: -0.8 + on * (0.3 - beat(t, 6) * 0.06),
          handRZ: 0.3 * on,
          headPitch: 0.12 * on,
          headYaw: beat(t, 1.3) * 0.12 * on,
          heat: on,
          mouth: -on,
          squash: -0.05 * on
        }
      }
    },
    puffs: [
      { at: [-0.5, 0.42], every: 0.5, from: 0.4, kind: 'steam' },
      { at: [0.5, 0.42], every: 0.5, from: 0.6, kind: 'steam' }
    ],
    seconds: 3.2
  },
  sorry: {
    frame: t => {
      const on = during(t, 0, 2.7, 0.3)

      return {
        pose: {
          brow: -on,
          earL: -on,
          earR: -on,
          handLX: -0.5 + on * 0.41,
          handLY: -0.8 + on * 0.22,
          handLZ: 0.08 + on * 0.38,
          handRX: 0.5 - on * 0.41,
          handRY: -0.8 + on * 0.22,
          handRZ: 0.08 + on * 0.38,
          headPitch: on * (0.12 + during(t, 0.7, 1.7) * 0.22),
          headRoll: on * 0.08,
          lookY: on * 0.6,
          mouth: -0.55 * on,
          squash: -0.1 * on
        }
      }
    },
    puffs: [{ at: [0.46, 0.36], from: 0.3, kind: 'sweat' }],
    seconds: 2.9
  },
  resolve: {
    frame: t => {
      const pump = during(t, 0.5, 1.7, 0.2)

      return {
        pose: {
          brow: 0.6,
          earL: 0.4,
          earR: 0.4,
          glow: 0.9,
          handRX: 0.46,
          handRY: -0.8 + pump * (0.75 + beat(t, 2.4) * 0.12),
          handRZ: 0.08 + pump * 0.3,
          hat: 1,
          headPitch: during(t, 1.7, 2.3) * 0.15,
          mouth: 0.4,
          y: hop(t, 0.5, 0.3, 0.09)
        }
      }
    },
    seconds: 2.4
  },
  happy: {
    frame: t => ({
      pose: {
        blush: 0.35,
        earL: 0.5 + beat(t, 3.6) * 0.5,
        earR: 0.5 + beat(t, 3.6) * 0.5,
        handLX: -0.56,
        handLY: -0.5 + beat(t, 1.8) * 0.12,
        handRX: 0.56,
        handRY: -0.5 + beat(t, 1.8) * 0.12,
        headRoll: beat(t, 0.9) * 0.13,
        mouth: 1,
        smile: 1,
        y: hop(t % 0.56, 0, 0.44, 0.17)
      }
    }),
    seconds: 2.5
  },
  love: {
    frame: t => ({
      glyph: t > 0.2 && t < 2.4 ? 'hearts' : 'none',
      pose: {
        blush: 1,
        earL: -0.2 + beat(t, 1) * 0.15,
        earR: -0.2 - beat(t, 1) * 0.15,
        glow: 0.7,
        handLX: -0.4,
        handLY: -0.2,
        handLZ: 0.44,
        handRX: 0.4,
        handRY: -0.2,
        handRZ: 0.44,
        headRoll: beat(t, 0.5) * 0.16,
        mouth: 0.9,
        smile: 1,
        spin: 0,
        squash: beat(t, 1) * 0.04
      }
    }),
    puffs: [{ at: [0.2, 0.62], every: 0.42, from: 0.3, kind: 'heart' }],
    seconds: 2.9
  },
  tired: {
    frame: t => {
      const yawn = during(t, 0.5, 2.2, 0.45)
      const rub = during(t, 2.5, 3.8, 0.25)

      return {
        pose: {
          brow: -0.4,
          earL: -0.8,
          earR: -0.8,
          glow: 0.2,
          handLY: -0.92,
          handRX: 0.5 - yawn * 0.4 - rub * 0.3,
          handRY: -0.86 + yawn * 0.72 + rub * (0.95 + beat(t, 3) * 0.05),
          handRZ: 0.08 + (yawn + rub) * 0.55,
          headPitch: 0.16 - yawn * 0.32,
          headRoll: 0.08 + rub * 0.08,
          lean: beat(t, 0.24) * 0.03,
          mouthOpen: yawn,
          openL: 0.45 * (1 - yawn),
          openR: 0.45 * (1 - yawn) * (1 - rub),
          squash: -0.05 + yawn * 0.1
        }
      }
    },
    seconds: 4.2
  },
  coffee: {
    frame: t => {
      const sip = during(t, 1, 2.6, 0.35)
      const kick = ramp(t, 2.8, 3.1)

      return {
        pose: {
          earL: -0.5 + kick * 1.3,
          earR: -0.5 + kick * 1.3,
          eyeSize: 1 + kick * 0.18,
          glow: 0.2 + kick * 0.7,
          handRX: 0.4 - sip * 0.24,
          handRY: -0.52 + sip * 0.3,
          handRZ: 0.5,
          headPitch: -0.16 * sip,
          openL: 0.5 + kick * 0.55 - sip * 0.45,
          openR: 0.5 + kick * 0.55 - sip * 0.45,
          propTilt: -0.55 * sip,
          smile: during(t, 3, 4.6) * 0.8,
          y: hop(t, 2.85, 0.3, 0.1)
        },
        prop: t < 4.5 ? 'mug' : 'none'
      }
    },
    puffs: [{ at: [0.38, -0.2], every: 0.55, from: 0.3, kind: 'steam' }],
    seconds: 4.9
  }
}

export const MOVES = { ...CALM_MOVES, ...SOCIAL_MOVES, ...TRAVEL_MOVES, ...work, ...feelings }
