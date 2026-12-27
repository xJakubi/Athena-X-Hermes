import { EMBER, type Painter, type Rgba } from '@/app/metal/engine'
import type { MetalHandle } from '@/app/metal/metal-surface'
import { box } from '@/app/metal/shapes'
import { clamp, Spring } from '@/app/metal/spring'

import { Burn, showBurn } from './burn'
import { Fold, type FoldGoal, type Placed } from './fold'
import { move, stop, tick } from './ticker'
import { type LiveWindow, OWN } from './windows'

/** Heights in px with the gap under each. A narrow sidebar puts an agent's step on a second line. */
const ROOM = { agent: 39, agentNarrow: 52, more: 22, own: 28 }
const AGENT_GAP = 5
const NARROW_PX = 250
/** From the frame's edge to the windows in it. */
const SIDE = 8

/** The frame keeps this much of its row free above, and below it as well once windows stand in it. */
const EDGE = 2
const EDGE_WITH = 24

const FACE: Rgba = [0.045, 0.05, 0.062, 1]
/** The frame has no face of its own: the row's title is read on the sidebar's ground, in either theme. */
const CLEAR: Rgba = [0, 0, 0, 0]
const COOLING = 2.2
const FIRST_FUEL = 0.6

interface Glow {
  burn: Burn
  /** Falls from 1 to 0 after every event. */
  light: number
  owed: number
}

interface Look {
  failed: boolean
  kind: LiveWindow['kind']
  over: boolean
}

/**
 * Everything under one row that moves: heights, light and the metal. React only says which windows there are and what
 * they read; every frame is written from here.
 */
export class Scene {
  readonly fold = new Fold()
  readonly surface: { current: MetalHandle | null } = { current: null }
  readonly cells = new Map<string, HTMLElement>()
  readonly lines = new Map<string, HTMLElement>()

  /** True until its row has been drawn once. What is open by then is simply there and does not open in front of him. */
  isNew = true
  onShut: (ids: readonly string[]) => void = () => {}

  private block: HTMLElement | null = null
  private room: HTMLElement | null = null
  private readonly glows = new Map<string, Glow>()
  private looks = new Map<string, Look>()
  private rowHeight = 0
  private written = 0
  private windows: readonly LiveWindow[] = []
  private shape = ''
  private narrow = false
  private still = false
  private inView = false
  private sight: IntersectionObserver | null = null

  readonly height = (): number => this.written

  attach(block: HTMLElement | null): void {
    this.block = block
    this.written = 0
    this.shape = ''
    this.sight?.disconnect()
    this.sight = null
    this.inView = false

    if (block) {
      // Told by the browser once a frame is laid out: asking for places here would lay the page out in the middle of it.
      this.sight = new IntersectionObserver(changes => {
        this.inView = changes.at(-1)?.isIntersecting ?? false
      })
      this.sight.observe(block)
    } else {
      stop(this.step)
      this.rowHeight = 0
      this.fit()
    }
  }

  attachRoom(room: HTMLElement | null): void {
    this.room = room
    this.fit()
  }

  /** The row's own size, and with it whether a window has room for one line or needs two. */
  measure(row: HTMLElement): boolean {
    const { offsetHeight: rowHeight, offsetWidth: width } = row
    const title = row.querySelector<HTMLElement>('.portal-session-open')?.offsetLeft
    const narrow = width > 0 && width < NARROW_PX
    const turned = narrow !== this.narrow

    this.rowHeight = rowHeight
    this.narrow = narrow
    this.block?.style.setProperty('--live-title', `${title ?? 0}px`)

    if (turned) {
      this.show(this.windows, true, this.still)
    }

    this.fit()
    this.surface.current?.wake()

    return narrow
  }

  /** Takes the windows there are now. `snap`: nobody sees the row move, so it is there at once. */
  show(windows: readonly LiveWindow[], snap: boolean, still: boolean): void {
    const shape = windows.map(({ closing, id, state }) => `${id} ${closing} ${state}`).join('|')
    const changed = snap || still !== this.still || shape !== this.shape

    this.windows = windows
    this.still = still
    this.shape = shape

    // Only words changed: nothing to move and nothing to draw.
    if (!changed) {
      return
    }

    this.looks = new Map(
      windows.map(({ id, kind, state }) => [id, { failed: state === 'failed', kind, over: state !== 'working' }])
    )

    for (const { id } of windows) {
      if (!this.glows.has(id)) {
        // Its first event came before there was a window to light up.
        this.glows.set(id, { burn: new Burn(), light: snap ? 0 : 1, owed: snap ? 0 : FIRST_FUEL })
      }
    }

    for (const id of this.glows.keys()) {
      if (!this.looks.has(id)) {
        this.glows.delete(id)
      }
    }

    this.fold.set(windows.map(this.goalOf), snap || still || !this.seen())
    this.write()
    this.fit()

    if (this.fold.moving) {
      move(this.step)
    } else {
      this.rest()
    }

    this.surface.current?.wake()
  }

  /** An event came in: light now, fuel for the line with the next text. */
  beat(id: string, light: number, fuel: number): void {
    const glow = this.glows.get(id)

    if (!glow) {
      return
    }

    glow.owed += fuel

    if (light > glow.light) {
      glow.light = light
      this.surface.current?.wake()
    }
  }

  /** Gives the lines what their windows' events were worth since the last time. */
  feedLines(now: number): void {
    for (const [id, glow] of this.glows) {
      const line = this.lines.get(id)

      if (line && (glow.owed || this.still)) {
        const before = glow.burn.level(now)
        showBurn(line, before, glow.burn.feed(glow.owed, now), this.still)
        glow.owed = 0
      }
    }
  }

  painter(): Painter {
    const shown = new Spring(this.isNew ? 1 : 0, 170, 26)
    shown.to = 1

    return ({ draw, dt, height, time, width }) => {
      if (Number.isFinite(dt)) {
        tick(time * 1000)
      }

      const open = this.fold.height
      const top = this.rowHeight || height
      const bottom = top + open - EDGE * (1 + clamp(open / EDGE_WITH))
      const alpha = shown.step(dt)
      let moving = this.fold.moving || !shown.resting

      for (const glow of this.glows.values()) {
        glow.light = Math.max(0, glow.light - dt * COOLING)
        moving ||= glow.light > 0
      }

      const lit = 0.15 + this.lightOf(OWN) * 0.75

      draw([box(width / 2, (EDGE + bottom) / 2, width / 2 - 1, (bottom - EDGE) / 2, { lit, rim: 2 })], {
        alpha,
        face: CLEAR,
        // Its glow would end in a straight line where the row ends.
        halo: 0,
        pad: 2
      })

      for (const cell of this.fold.placed()) {
        this.drawWindow(draw, cell, top, width, bottom)
      }

      return moving
    }
  }

  private drawWindow(
    draw: Parameters<Painter>[0]['draw'],
    { grow, id, size, y }: Placed,
    top: number,
    width: number,
    bottom: number
  ): void {
    const look = this.looks.get(id)

    if (look?.kind !== 'agent' || grow < 0.03) {
      return
    }

    const tall = size - AGENT_GAP
    const lit = look.over && !this.lightOf(id) ? 0.05 : 0.25 + this.lightOf(id) * 0.9

    draw(
      [
        box(width / 2, top + y + tall / 2, (width / 2 - SIDE) * grow, (tall / 2) * grow, {
          lit,
          r: 3,
          rim: 2 + 14 * (1 - clamp(grow))
        })
      ],
      { clip: [2, EDGE + 1, width - 4, bottom - EDGE - 2], face: FACE, ice: look.failed ? EMBER : undefined }
    )
  }

  private readonly step = (dt: number): boolean => {
    const moving = this.fold.step(dt)
    this.write()

    if (!moving) {
      this.rest()
    }

    return moving
  }

  private readonly goalOf = ({ closing, id, kind }: LiveWindow): FoldGoal => ({
    id,
    open: !closing,
    size: kind === 'agent' ? (this.narrow ? ROOM.agentNarrow : ROOM.agent) : ROOM[kind]
  })

  private lightOf(id: string): number {
    return this.glows.get(id)?.light ?? 0
  }

  /** Outside the list's view, or in a window that is not drawn, there is nobody to watch the row move. */
  private seen(): boolean {
    return this.inView && !document.hidden
  }

  private write(): void {
    const height = this.fold.height

    if (this.block && height !== this.written) {
      this.written = height
      this.block.style.height = `${height}px`
    }

    for (const { grow, id, room, y } of this.fold.placed()) {
      const cell = this.cells.get(id)

      // The words come once their window is about as wide as they are.
      if (cell) {
        cell.style.transform = `translateY(${y.toFixed(2)}px)`
        cell.style.opacity = clamp((Math.min(grow, room) - 0.6) / 0.3).toFixed(2)
      }
    }
  }

  private rest(): void {
    const { shut } = this.fold

    this.fit()

    if (shut.length) {
      this.onShut(shut)
    }
  }

  /** The canvas gets the tallest size of a movement once, not a new one every frame. */
  private fit(): void {
    if (this.room) {
      const windows = Math.max(this.fold.goal, this.fold.height)
      this.room.style.height = windows && this.rowHeight ? `${this.rowHeight + windows}px` : '100%'
    }
  }
}
