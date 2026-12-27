import { clamp, Spring } from '@/app/metal/spring'

export interface FoldGoal {
  id: string
  open: boolean
  /** What it takes up when open, with the gap under it, in px. */
  size: number
}

interface Cell extends FoldGoal {
  /** The metal's own opening, a little past its size and back. */
  grow: Spring
  /** Its share of its full height. Never past it: the rows below would bounce. */
  room: Spring
}

export interface Placed {
  grow: number
  id: string
  room: number
  size: number
  y: number
}

/** Space under the last window, inside and below the frame. */
export const FOOT = 7
/** The foot arrives with the first of the windows' height. */
const FOOT_WITH = 24
/** Layout keeps 1/64 px; whole steps of 1/8 add up without a rest, so a row's settled height is one number. */
const STEPS = 8

/** The windows under one row: how far each is open and how tall that makes the row. */
export class Fold {
  private cells: Cell[] = []

  /** Takes the windows in their order. `snap` puts everything in place at once. */
  set(goals: readonly FoldGoal[], snap: boolean): void {
    const before = new Map(this.cells.map(cell => [cell.id, cell]))

    this.cells = goals.map(goal => {
      const cell = before.get(goal.id) ?? { ...goal, grow: new Spring(0, 170, 17), room: new Spring(0, 190, 27) }
      const to = goal.open ? 1 : 0

      cell.open = goal.open
      cell.size = goal.size
      cell.grow.to = to
      cell.room.to = to

      if (snap) {
        cell.grow.set(to)
        cell.room.set(to)
      }

      return cell
    })
  }

  /** Moves on by `dt` seconds and says whether anything still moves. */
  step(dt: number): boolean {
    for (const { grow, room } of this.cells) {
      grow.step(dt)
      room.step(dt)
    }

    return this.moving
  }

  get moving(): boolean {
    return this.cells.some(({ grow, room }) => !grow.resting || !room.resting)
  }

  /** The windows that are shut and still. */
  get shut(): string[] {
    return this.cells.filter(({ grow, open, room }) => !open && grow.resting && room.resting).map(cell => cell.id)
  }

  get height(): number {
    return Fold.heightOf(this.cells.reduce((sum, { room, size }) => sum + size * clamp(room.value), 0))
  }

  /** The height it is on its way to. */
  get goal(): number {
    return Fold.heightOf(this.cells.reduce((sum, { open, size }) => sum + (open ? size : 0), 0))
  }

  placed(): Placed[] {
    let y = 0

    return this.cells.map(({ grow, id, room, size }) => {
      const at = y
      y += size * clamp(room.value)

      return { grow: Math.max(0, grow.value), id, room: clamp(room.value), size, y: at }
    })
  }

  private static heightOf(windows: number): number {
    return Math.round((windows + FOOT * clamp(windows / FOOT_WITH)) * STEPS) / STEPS
  }
}
