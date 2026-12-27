import { MOVES } from './moves'
import type { PuffKind } from './moves-calm'
import { createRig, type Rig, type RobotKind, stepRig } from './rig'

export type MoveName = Extract<keyof typeof MOVES, string>

export interface Speck {
  age: number
  kind: PuffKind
  life: number
  size: number
  turn: number
  vx: number
  vy: number
  x: number
  y: number
}

export interface Performer {
  /** The move on now. */
  move: MoveName
  rig: Rig
  specks: Speck[]
  /** Start a move; what was on breaks off through the springs. */
  play: (move: MoveName) => void
  /** Returns true on the frame a move that ends by itself is over. */
  step: (dt: number, look: { x: number; y: number }, dir?: number) => boolean
}

/** Life in seconds, rise, pull of gravity, spread. */
const SPECKS: Record<PuffKind, readonly [number, number, number, number]> = {
  drop: [1.1, 0.9, -1.4, 0.9],
  heart: [1.5, 0.5, 0, 0.16],
  note: [1.6, 0.42, 0, 0.14],
  spark: [0.5, 1.3, -4.2, 1.5],
  star: [0.8, 1, -1.8, 1.3],
  steam: [1, 0.5, 0.25, 0.18],
  sweat: [0.8, 0.1, -1.7, 0.08],
  zzz: [2.4, 0.26, 0, 0.1]
}

const CLOSED: ReadonlySet<string> = new Set(['sleep', 'petted', 'love', 'happy', 'tired', 'polish'])

function speck(kind: PuffKind, at: readonly [number, number], random: () => number): Speck {
  const [life, rise, , spread] = SPECKS[kind]

  return {
    age: 0,
    kind,
    life: life * (0.8 + random() * 0.4),
    size: 0.8 + random() * 0.4,
    turn: (random() - 0.5) * 0.7,
    vx: (random() - 0.5) * spread * 2,
    vy: rise * (0.7 + random() * 0.6),
    x: at[0] + (random() - 0.5) * 0.08,
    y: at[1]
  }
}

export function createPerformer(kind: () => RobotKind, random: () => number = Math.random): Performer {
  let clock = random() * 10
  let since = 0
  let blinkAt = 1.5
  let over = false

  const performer: Performer = {
    move: 'idle',
    play: move => {
      performer.move = move
      since = 0
      over = false
    },
    rig: createRig(),
    specks: [],
    step: (dt, look, dir = 0) => {
      const move = MOVES[performer.move]!
      const before = since
      since += dt
      clock += dt

      const frame = move.frame(since, { dir, look })
      const pose = { ...frame.pose }

      // Alive before anything else: he breathes, and the drop hovers.
      pose.squash = (pose.squash ?? 0) + Math.sin(clock * 2.1) * 0.012
      pose.y = (pose.y ?? 0) + (kind() === 'drop' ? 0.06 + Math.sin(clock * 1.7) * 0.035 : 0)

      if (clock > blinkAt) {
        if (!CLOSED.has(performer.move)) {
          pose.openL = Math.min(pose.openL ?? 1, 0.02)
          pose.openR = Math.min(pose.openR ?? 1, 0.02)
        }

        if (clock > blinkAt + 0.1) {
          // Now and then twice in a row, as people do.
          blinkAt = clock + (random() < 0.2 ? 0.16 : 2 + random() * 4.5)
        }
      }

      stepRig(performer.rig, { ...frame, pose }, dt)

      for (const { at, count = 1, every, from = 0, kind: puff } of move.puffs ?? []) {
        const due = every
          ? since >= from && Math.floor((since - from) / every) > Math.floor((before - from) / every)
          : before <= from && since > from

        if (due && (!move.seconds || since < move.seconds)) {
          for (let made = 0; made < count; made += 1) {
            performer.specks.push(speck(puff, at, random))
          }
        }
      }

      for (const item of performer.specks) {
        item.age += dt
        item.vy += SPECKS[item.kind][2] * dt
        item.x += item.vx * dt + (item.kind === 'zzz' || item.kind === 'note' ? Math.sin(item.age * 3) * 0.12 * dt : 0)
        item.y += item.vy * dt
      }

      performer.specks = performer.specks.filter(item => item.age < item.life).slice(-40)

      const ended = !over && move.seconds !== undefined && since >= move.seconds
      over ||= ended

      return ended
    }
  }

  return performer
}

const PATHS: Partial<Record<PuffKind, string>> = {
  heart: 'M0 4C-6-1-4.5-5-2-5-.8-5 0-4 0-3.2 0-4 .8-5 2-5 4.500-5 6-1 0 4Z',
  note: 'M-1 4a2 1.600 0 1 1 0-2.800V-5l5-1.200v2l-4 1V2.500A2 1.600 0 0 1-1 4Z',
  star: 'M0-5 1.200-1.200 5 0 1.200 1.200 0 5-1.200 1.200-5 0-1.200-1.200Z',
  sweat: 'M0-5C2-2 3 0 3 1.500A3 3 0 0 1-3 1.500C-3 0-2-2 0-5Z'
}

const shapes = new Map<PuffKind, Path2D>()

/** Draws the specks over him. The canvas covers the same field he is drawn in: 3 units tall, feet near the bottom. */
export function drawSpecks(canvas: HTMLCanvasElement, specks: readonly Speck[], light: string): void {
  const c = canvas.getContext('2d')

  if (!c) {
    return
  }

  const unit = canvas.height / 3
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.clearRect(0, 0, canvas.width, canvas.height)

  for (const { age, kind, life, size, turn, x, y } of specks) {
    const k = age / life
    const grow = Math.min(1, age * 7) * (kind === 'steam' ? 0.7 + k * 1.3 : 1 - Math.max(0, k - 0.7) * 1.6)
    const r = unit * 0.0165 * size * grow

    c.setTransform(r, 0, 0, r, canvas.width / 2 + x * unit, canvas.height / 2 - y * unit)
    c.rotate(turn)
    c.globalAlpha = Math.min(1, (1 - k) * 2.2) * (kind === 'steam' ? 0.75 : 1)
    c.fillStyle = kind === 'heart' ? '#ff6b8f' : kind === 'spark' ? '#ffc861' : light

    if (kind === 'zzz') {
      c.font = `600 ${9 + k * 6}px Geist, system-ui, sans-serif`
      c.fillText('z', -4, 4)
    } else if (kind === 'steam' || kind === 'drop' || kind === 'spark') {
      if (kind === 'steam') {
        const soft = c.createRadialGradient(0, 0, 0, 0, 0, 5)
        soft.addColorStop(0, '#d5d8e0')
        soft.addColorStop(1, 'rgb(213 216 224 / 0)')
        c.fillStyle = soft
      }

      c.beginPath()
      c.arc(0, 0, kind === 'steam' ? 5 : kind === 'drop' ? 3.4 : 1.7, 0, Math.PI * 2)
      c.fill()
    } else {
      let path = shapes.get(kind)

      if (!path) {
        path = new Path2D(PATHS[kind])
        shapes.set(kind, path)
      }

      c.fill(path)
    }
  }
}
