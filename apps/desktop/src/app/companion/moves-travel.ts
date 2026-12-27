import { beat, during, type Move, ramp } from './moves-calm'

/** Getting about, and resting on a ledge. `dir` is the way he is headed: -1 left, 1 right. */
export const TRAVEL_MOVES: Record<string, Move> = {
  walk: {
    frame: (t, { dir }) => {
      const stride = beat(t, 1.7)
      const lift = beat(t, 1.7, 0.25)

      return {
        pose: {
          bodyYaw: dir * 0.7,
          earL: 0.15 + Math.abs(stride) * 0.2,
          earR: 0.15 + Math.abs(stride) * 0.2,
          footLX: -0.1 + dir * stride * 0.17,
          footLY: Math.max(0, lift * dir) * 0.13,
          footRX: 0.1 - dir * stride * 0.17,
          footRY: Math.max(0, -lift * dir) * 0.13,
          handLX: -0.44 - dir * stride * 0.14,
          handLZ: 0.12,
          handRX: 0.44 + dir * stride * 0.14,
          handRZ: 0.12,
          headRoll: stride * 0.05,
          headYaw: dir * 0.55,
          lean: dir * 0.05,
          lookX: dir * 0.7,
          mouth: 0.4,
          y: Math.abs(lift) * 0.035
        }
      }
    }
  },
  leap: {
    frame: (t, { dir }) => ({
      pose: {
        bodyYaw: dir * 0.4,
        footLX: -0.2,
        footLY: 0.12,
        footRX: 0.2,
        footRY: 0.05,
        handLX: -0.6,
        handLY: -0.15,
        handRX: 0.6,
        handRY: -0.15,
        headYaw: dir * 0.3,
        lean: dir * 0.14 * (1 - ramp(t, 0.2, 0.5)),
        lookX: dir * 0.6,
        lookY: -0.3,
        mouthOpen: 0.3,
        squash: 0.1
      }
    })
  },
  jet: {
    frame: (t, { dir }) => ({
      pose: {
        bodyYaw: dir * 0.35,
        brow: 0.35,
        earL: -0.5 + beat(t, 9) * 0.08,
        earR: -0.5 - beat(t, 9) * 0.08,
        footLX: -0.12,
        footLY: -0.04,
        footRX: 0.12,
        footRY: -0.04,
        glow: 1,
        handLX: -0.56,
        handLY: -0.72 + beat(t, 5) * 0.03,
        handRX: 0.56,
        handRY: -0.72 - beat(t, 5) * 0.03,
        headYaw: dir * 0.3,
        lean: dir * 0.2 * during(t, 0, 30, 0.3),
        lookX: dir * 0.7,
        lookY: 0.2,
        mouth: 0.8,
        smile: 0.2,
        squash: 0.06
      }
    }),
    puffs: [
      { at: [-0.13, -1.26], every: 0.07, kind: 'spark' },
      { at: [0.13, -1.26], every: 0.07, from: 0.035, kind: 'spark' },
      { at: [0, -1.3], every: 0.16, kind: 'steam' }
    ]
  },
  /** Through the air without having chosen to. */
  fall: {
    frame: t => ({
      pose: {
        earL: 0.9,
        earR: 0.9,
        eyeSize: 1.25,
        footLX: -0.24,
        footLY: beat(t, 3) * 0.08 + 0.08,
        footRX: 0.24,
        footRY: beat(t, 3, 0.5) * 0.08 + 0.08,
        handLX: -0.62,
        handLY: 0.1 + beat(t, 4) * 0.2,
        handRX: 0.62,
        handRY: 0.1 - beat(t, 4) * 0.2,
        mouthOpen: 0.7
      }
    })
  },
  land: {
    frame: t => ({
      pose: {
        footLX: -0.24,
        footRX: 0.24,
        handLX: -0.58,
        handLY: -0.62,
        handRX: 0.58,
        handRY: -0.62,
        headPitch: during(t, 0, 0.36, 0.08) * 0.16,
        squash: -0.15 * during(t, 0, 0.34, 0.06)
      }
    }),
    seconds: 0.5
  },
  /** Sat on the edge, legs swinging. */
  perch: {
    frame: (t, { look }) => ({
      pose: {
        earL: beat(t, 0.21) * 0.1,
        earR: beat(t, 0.21, 0.3) * 0.1,
        footLY: -0.03 + beat(t, 0.55) * 0.06,
        footLZ: beat(t, 0.55, 0.25) * 0.08,
        footRY: -0.03 + beat(t, 0.55, 0.5) * 0.06,
        footRZ: beat(t, 0.55, 0.75) * 0.08,
        handLX: -0.36,
        handLY: -0.94,
        handLZ: 0.12,
        handRX: 0.36,
        handRY: -0.94,
        handRZ: 0.12,
        headPitch: -look.y * 0.14,
        headRoll: beat(t, 0.11) * 0.05,
        headYaw: look.x * 0.32,
        lookX: look.x,
        lookY: look.y,
        mouth: 0.3,
        sit: 1
      }
    })
  },
  /** No room for all of him: half behind the window's edge, leaning in to see. */
  peek: {
    frame: (t, { look }) => ({
      pose: {
        earL: 0.4,
        earR: 0.4,
        handLX: -0.4,
        handLY: -0.3,
        handLZ: 0.3,
        headRoll: -0.14,
        headYaw: -0.25 + look.x * 0.2,
        lean: -0.16 + beat(t, 0.13) * 0.05,
        lookX: -0.5 + look.x * 0.5,
        lookY: look.y
      }
    })
  }
}
