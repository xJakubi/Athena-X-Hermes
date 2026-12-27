import { type Frame, REST } from './rig'

/** What a move may look at: the way he is headed, and where the user's pointer is from him, -1 to 1 each way. */
export interface Stage {
  dir: number
  look: { x: number; y: number }
}

export const PUFFS = ['zzz', 'heart', 'spark', 'steam', 'note', 'sweat', 'star', 'drop'] as const
export type PuffKind = (typeof PUFFS)[number]

export interface Puff {
  at: readonly [number, number]
  count?: number
  /** Seconds between puffs; without it the puff happens once. */
  every?: number
  from?: number
  kind: PuffKind
}

export interface Move {
  frame: (t: number, stage: Stage) => Frame
  puffs?: readonly Puff[]
  /** Ends by itself. Without it the move holds until something else happens. */
  seconds?: number
}

const beat = (t: number, hz: number, phase = 0) => Math.sin((t * hz + phase) * Math.PI * 2)
const ramp = (t: number, from: number, to: number) => {
  const k = Math.min(1, Math.max(0, (t - from) / (to - from)))

  return k * k * (3 - 2 * k)
}
/** Up and back down between two moments. */
const during = (t: number, from: number, to: number, soft = 0.2) => ramp(t, from, from + soft) - ramp(t, to - soft, to)
const hop = (t: number, from: number, seconds: number, height: number) => {
  const k = (t - from) / seconds

  return k > 0 && k < 1 ? 4 * height * k * (1 - k) : 0
}
const pick = (on: boolean, yes: number, no = 0) => (on ? yes : no)

/** Standing about. He follows the pointer with his eyes first and his head after. */
const calm: Record<string, Move> = {
  idle: {
    frame: (_, { look }) => ({
      pose: { headPitch: -look.y * 0.16, headYaw: look.x * 0.32, lookX: look.x, lookY: look.y }
    })
  },
  look: {
    frame: t => {
      const side = during(t, 0.2, 1.5) * -1 + during(t, 1.7, 3)

      return { pose: { earL: 0.3, earR: 0.3, headRoll: side * 0.1, headYaw: side * 0.6, lookX: side, lookY: 0.15 } }
    },
    seconds: 3.3
  },
  stretch: {
    frame: t => {
      const up = during(t, 0.2, 2.3, 0.5)
      const shake = during(t, 2.3, 3, 0.15)

      return {
        pose: {
          ...(up > 0.05 && { handLX: -0.42 - 0.1 * up, handRX: 0.42 + 0.1 * up }),
          earL: up * 0.9 + shake * beat(t, 9) * 0.5,
          earR: up * 0.9 - shake * beat(t, 9) * 0.5,
          handLY: REST.handLY + up * 1.15,
          handRY: REST.handRY + up * 1.2,
          headPitch: -0.25 * up,
          headRoll: shake * beat(t, 6) * 0.12,
          lean: up * beat(t, 0.45) * 0.1,
          mouthOpen: up * 0.35,
          openL: 1 - up,
          openR: 1 - up,
          squash: up * 0.12
        }
      }
    },
    seconds: 3.2
  },
  hum: {
    frame: t => ({
      pose: {
        bodyYaw: beat(t, 0.7) * 0.18,
        earL: 0.25 + beat(t, 1.4) * 0.25,
        earR: 0.25 - beat(t, 1.4) * 0.25,
        footRY: Math.max(0, beat(t, 1.4)) * 0.06,
        handLX: -0.46 + beat(t, 0.7) * 0.06,
        handRX: 0.46 + beat(t, 0.7) * 0.06,
        headRoll: beat(t, 0.7) * 0.16,
        lean: beat(t, 0.7) * 0.05,
        mouth: 0.6,
        smile: 0.85
      }
    }),
    puffs: [{ at: [0.62, 0.35], every: 1.1, from: 0.4, kind: 'note' }],
    seconds: 6
  },
  polish: {
    frame: t => {
      const on = during(t, 0.2, 2.5, 0.3)

      return {
        pose: {
          handRX: REST.handRX * (1 - on) + on * (0.08 + Math.cos(t * 9) * 0.2),
          handRY: REST.handRY * (1 - on) + on * (0.1 + Math.sin(t * 9) * 0.13),
          handRZ: 0.08 + on * 0.56,
          headPitch: on * 0.06,
          headRoll: on * -0.08,
          openL: 1 - on * 0.92,
          openR: 1 - on * 0.92,
          smile: ramp(t, 2.4, 2.8)
        }
      }
    },
    puffs: [{ at: [0.22, 0.32], count: 3, from: 2.6, kind: 'star' }],
    seconds: 3.4
  },
  sleep: {
    frame: t => ({
      pose: {
        brow: -0.15,
        earL: -1,
        earR: -1,
        glow: 0.12 + 0.06 * beat(t, 0.22),
        handLX: -0.3,
        handLY: -1.02,
        handLZ: 0.3,
        handRX: 0.3,
        handRY: -1.02,
        handRZ: 0.3,
        headPitch: 0.34 + 0.05 * beat(t, 0.22),
        headRoll: 0.16,
        openL: 0,
        openR: 0,
        sit: 1,
        squash: 0.03 * beat(t, 0.22)
      }
    }),
    puffs: [{ at: [0.42, 0.45], every: 2.3, from: 1.2, kind: 'zzz' }]
  },
  wake: {
    frame: t => ({
      pose: {
        earL: 0.9,
        earR: 0.9,
        eyeSize: 1 + during(t, 0.05, 0.7) * 0.3,
        headYaw: during(t, 0.6, 1.3, 0.1) * beat(t, 5) * 0.3,
        y: hop(t, 0, 0.36, 0.2)
      }
    }),
    seconds: 1.5
  }
}

/** Attention on the user. */
const social: Record<string, Move> = {
  wave: {
    frame: t => {
      const up = during(t, 0.1, 2.2, 0.25)

      return {
        pose: {
          earL: up * 0.6,
          earR: up * 0.6 + up * beat(t, 2.4) * 0.3,
          handRX: 0.5 + up * (0.22 + beat(t, 2.4) * 0.15),
          handRY: REST.handRY + up * 1.0,
          handRZ: 0.08 + up * 0.2,
          headRoll: up * 0.15,
          lean: up * -0.05,
          mouth: up,
          smile: up
        }
      }
    },
    seconds: 2.5
  },
  watch: {
    frame: t => ({
      pose: {
        bodyPitch: 0.1,
        earL: 0.5 + Math.max(0, beat(t, 0.4)) * 0.2,
        earR: 0.5,
        handLX: -0.24,
        handLY: -0.72,
        handLZ: 0.36,
        handRX: 0.24,
        handRY: -0.72,
        handRZ: 0.36,
        headPitch: 0.2 + 0.04 * beat(t, 0.9),
        headRoll: 0.1 * beat(t, 0.13),
        headYaw: -0.34,
        lookX: -0.6 + 0.35 * beat(t, 0.5),
        lookY: -0.9
      }
    })
  },
  ask: {
    frame: t => {
      const k = t % 5
      const wave = during(k, 0.2, 1.9, 0.2)

      return {
        glyph: k > 2.3 && k < 4.4 ? 'question' : 'none',
        pose: {
          earL: 0.6,
          earR: 0.2 + wave * 0.5,
          eyeSize: 1.1,
          footRY: k > 2.4 ? Math.max(0, beat(t, 2)) * 0.07 : 0,
          handLX: -0.5 - pick(k > 2.4, 0.08),
          handLY: -0.8 + pick(k > 2.4, 0.3),
          handRX: 0.5 + wave * (0.16 + beat(t, 2.6) * 0.14) + pick(k > 2.4, 0.08),
          handRY: -0.8 + wave * 1.0 + pick(k > 2.4, 0.3),
          handRZ: 0.1 + wave * 0.35,
          headRoll: pick(k > 2.4, 0.2),
          lean: wave * -0.04,
          y: hop(k, 0.3, 0.4, 0.12)
        }
      }
    }
  },
  petted: {
    frame: (t, { look }) => ({
      pose: {
        blush: 0.7,
        earL: -0.35 + beat(t, 1.1) * 0.12,
        earR: -0.35 - beat(t, 1.1) * 0.12,
        footRY: Math.max(0, beat(t, 6)) * 0.07,
        headPitch: -0.12,
        headRoll: look.x * 0.22,
        mouth: 0.9,
        smile: 1,
        squash: -0.05 + 0.03 * beat(t, 1.1)
      }
    }),
    puffs: [{ at: [0.3, 0.6], every: 1.3, from: 0.7, kind: 'heart' }]
  },
  poked: {
    frame: t => ({
      pose: {
        earL: 0.8,
        earR: 0.8,
        eyeSize: 1.25,
        handLY: -0.35,
        handRY: -0.35,
        headX: during(t, 0, 0.5, 0.1) * 0.09,
        lean: during(t, 0, 0.7, 0.12) * 0.22,
        mouthOpen: during(t, 0, 0.8) * 0.5,
        y: hop(t, 0, 0.32, 0.14)
      }
    }),
    seconds: 1.1
  },
  dizzy: {
    frame: t => {
      const fade = 1 - ramp(t, 1.6, 2.4)

      return {
        glyph: t < 1.7 ? 'crosses' : 'none',
        pose: {
          earL: -0.5,
          earR: 0.1,
          headPitch: beat(t, 1.3, 0.25) * 0.14 * fade,
          headRoll: beat(t, 1.3) * 0.22 * fade,
          lean: beat(t, 0.65) * 0.08 * fade,
          mouth: -0.4
        }
      }
    },
    puffs: [{ at: [0, 0.75], count: 4, kind: 'star' }],
    seconds: 2.5
  },
  dangle: {
    frame: t => ({
      pose: {
        earL: 0.9,
        earR: 0.9,
        eyeSize: 1.2,
        footLX: -0.13 + beat(t, 1.7) * 0.07,
        footLY: -0.05,
        footRX: 0.13 + beat(t, 1.7, 0.3) * 0.07,
        footRY: -0.05,
        handLX: -0.36,
        handLY: 0.2 + beat(t, 3) * 0.05,
        handRX: 0.36,
        handRY: 0.2 - beat(t, 3) * 0.05,
        mouthOpen: 0.35,
        squash: 0.1
      }
    })
  }
}

export const CALM_MOVES = calm
export const SOCIAL_MOVES = social
export { beat, during, hop, pick, ramp }
