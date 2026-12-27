import { calmFrames } from '@/lib/calm-frames'

import { $companion, COMPANION_SIZES, setCompanion } from './companion-store'
import { edgeOf, type Figure, findHome, findLedges, findStroll, type Home, isClear, isFree, isWayFree } from './ground'
import { createMind, isQuietTime, isWorking, type Reaction, steady, whim } from './mind'
import { createPerformer, drawSpecks, type MoveName } from './performer'
import { createRobotRenderer } from './robot-renderer'
import { forgetStaleTurns, openSenses, shownSession } from './senses'
import { type Touch, watchTouch } from './touch'
import { createTravel, type Gait, type Point } from './travel'
import { createVoice, type Occasion } from './words'

export interface Line {
  side: 'above' | 'below' | 'left' | 'right'
  text: string
}

export interface LifeParts {
  canvas: HTMLCanvasElement
  hit: HTMLElement
  over: HTMLCanvasElement
  root: HTMLElement
}

export interface Life {
  /** Stays put, for as long as his own menu is open over him. */
  hold: (on: boolean) => void
  stop: () => void
}

const KIND = 'bit'
const LIGHT = [110 / 255, 168 / 255, 1] as const
const LIGHT_CSS = 'rgb(150 192 255)'

/** How far down the canvas his feet are: he stands on -1.25 in a field three units tall. */
const FEET = 0.5 + 1.25 / 3
const WIDE = 0.95
const TRAVEL_MOVE: Record<Exclude<Gait, 'stand'>, MoveName> = {
  jet: 'jet',
  leap: 'leap',
  thrown: 'fall',
  walk: 'walk'
}
const RESTING: ReadonlySet<MoveName> = new Set(['idle', 'peek', 'perch', 'watch'])

/** Work changes hands faster than anyone can follow, so each piece is shown at least this long. */
const DWELL = 1.3
const LOOK_ROUND = 0.45
const LINE_SECONDS = 3.8
/** Driven off twice within this long, by a reply that keeps scrolling, he waits at the edge for as long again. */
const RESTLESS = 25
const THROWN_ABOVE = 1100
const SNAP = 28

const near = (a: Point, b: Point, within = 20) => Math.hypot(a.x - b.x, a.y - b.y) <= within
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const seconds = () => performance.now() / 1000

/** Null when this machine cannot draw him. `still` is reduced motion: he is there, but nothing moves by itself. */
export function startLife(parts: LifeParts, say: (line: Line | null) => void, still: boolean): Life | null {
  const { canvas, hit, over, root } = parts
  let renderer = createRobotRenderer(canvas, KIND)

  if (!renderer) {
    return null
  }

  const mind = createMind(seconds())
  const voice = createVoice()
  const performer = createPerformer(() => KIND)
  const ending = new AbortController()
  const { signal } = ending

  let size = 0
  let figure: Figure = { height: 0, width: 0 }
  const travel = createTravel(() => size)
  const { walker } = travel

  let home: Home = { at: { x: 0, y: 0 }, peek: false }
  let atHome = true
  let bound: 'home' | 'stroll' = 'home'
  let legs = 0
  let legAt = 0

  let queue: MoveName[] = []
  let acting = false
  let since = 0
  let held = false
  let paused = false

  let lookAt = 0
  let blocked = 0
  let cleared = 0
  let drivenAt = Number.NEGATIVE_INFINITY
  let edgeUntil = 0
  let pointer: Point & { at: number } = { at: Number.NEGATIVE_INFINITY, x: 0, y: 0 }
  let lineUntil = 0

  const chosen = (): null | Point => {
    const spot = $companion.get().home

    return (
      spot && {
        x: clamp(window.innerWidth - spot.right, figure.width / 2, window.innerWidth - figure.width / 2),
        y: clamp(spot.top, figure.height + 60, window.innerHeight - 4)
      }
    )
  }

  /** A shelf appears under him wherever there is nothing else to stand on. */
  const footing = () => {
    const { x, y } = walker.at

    const onLedge = findLedges(figure).some(
      ledge => Math.abs(ledge.y - y) < 3 && x >= ledge.left - figure.width && x <= ledge.right + figure.width
    )

    root.toggleAttribute('data-shelf', walker.gait === 'stand' && !held && atHome && !home.peek && !onLedge)
  }

  const arrive = (gait: Gait) => {
    if (gait === 'thrown') {
      const { cheeky } = $companion.get()
      queue = cheeky ? ['dizzy', 'mad'] : ['dizzy']
      legs = 0
      legAt = 0
      speak('dizzy')
    } else {
      atHome = bound === 'home'
      legAt = seconds() + 4 + Math.random() * 9
      queue = [...(gait === 'walk' ? [] : (['land'] as MoveName[])), ...queue]

      if (!atHome && Math.random() < 0.5) {
        queue.push(Math.random() < 0.5 ? 'look' : 'stretch')
      }
    }

    blocked = 0
    cleared = 0
    footing()
  }

  const setOff = (to: Point, clear: boolean) => {
    acting = false

    if (still) {
      travel.put(to)
      arrive('walk')
      queue = []

      return
    }

    travel.go(to, clear)
    footing()
  }

  const goHome = () => {
    home = seconds() < edgeUntil ? edgeOf(figure) : findHome(figure, chosen())
    legs = 0
    bound = 'home'

    if (near(home.at, walker.at, 1)) {
      atHome = true
      footing()
    } else {
      atHome = false
      setOff(home.at, Math.abs(home.at.y - walker.at.y) < 3 && isWayFree(walker.at, home.at, figure))
    }
  }

  /** On to another place. Prefers one he can walk to, since walking is the nicer thing to watch. */
  const stroll = (): boolean => {
    const places = Array.from({ length: 6 }, () => findStroll(figure, Math.random)).filter(
      place => place !== null && !near(place, walker.at, figure.width)
    ) as Point[]

    const walkable = places.find(to => Math.abs(to.y - walker.at.y) < 3 && isWayFree(walker.at, to, figure))
    const to = walkable ?? places[0]

    if (!to) {
      return false
    }

    legs -= 1
    bound = 'stroll'
    atHome = false
    setOff(to, Boolean(walkable))

    return true
  }

  function speak(occasion: Occasion, took?: number) {
    if (!$companion.get().talks || home.peek) {
      return
    }

    const { x, y } = walker.at
    const { height, width } = figure
    const now = new Date()
    const time = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`
    const text = voice.say(occasion, seconds(), { clock: time, seconds: took })

    if (!text) {
      return
    }

    const long = Math.min(190, text.length * 7 + 26)
    const wrapped = 26 + 18 * Math.ceil((text.length * 7) / 94)
    const middle = y - height * 0.72
    const sides: readonly (readonly [Line['side'], number, number, number, number])[] = [
      ['left', x - width / 2 - 8 - long, middle - 17, long, 34],
      ['right', x + width / 2 + 8, middle - 17, long, 34],
      ['below', x - 60, y + 14, 120, wrapped],
      ['above', x - 60, y - height - 10 - wrapped, 120, wrapped]
    ]

    const side = sides.find(([, left, top, wide, tall]) =>
      isClear({ bottom: top + tall, left, right: left + wide, top })
    )?.[0]

    if (side) {
      say({ side, text })
      lineUntil = seconds() + LINE_SECONDS
    }
  }

  const react = (reaction: null | Reaction) => {
    if (!reaction || held) {
      return
    }

    if (reaction.acts.length > 0) {
      queue = still ? [] : [...reaction.acts]
      acting = false
    }

    if (reaction.say) {
      speak(reaction.say, reaction.seconds)
    }
  }

  const resize = () => {
    const next = COMPANION_SIZES[$companion.get().size]
    const ratio = Math.max(2, window.devicePixelRatio || 1)

    size = next
    figure = { height: Math.round(size * 0.71), width: Math.round(size * 0.47) }
    root.style.setProperty('--size', `${size}px`)

    for (const surface of [canvas, over]) {
      surface.width = Math.round(size * WIDE * ratio)
      surface.height = Math.round(size * ratio)
    }

    home = findHome(figure, chosen())
    legs = 0
    atHome = true
    travel.put(home.at)
    footing()
  }

  const touch: Touch = watchTouch(
    hit,
    {
      onGrab: () => {
        held = true
        queue = []
        acting = false
        legs = 0
        performer.play('dangle')
        footing()
      },
      onPoke: times => react({ acts: [times > 3 ? 'dizzy' : 'poked'], ...(times === 4 && { say: 'dizzy' }) }),
      onRelease: ({ speed }, shakes) => {
        held = false

        if (!still && Math.hypot(speed.x, speed.y) > THROWN_ABOVE) {
          const force = Math.min(1, 2600 / Math.hypot(speed.x, speed.y))
          atHome = false
          travel.throwAt({ x: speed.x * force, y: speed.y * force })
          footing()

          return
        }

        const ledge = findLedges(figure).find(({ y }) => Math.abs(y - walker.at.y) < SNAP)
        const at = {
          x: clamp(walker.at.x, figure.width / 2, window.innerWidth - figure.width / 2),
          y: clamp(ledge?.y ?? walker.at.y, figure.height + 60, window.innerHeight - 4)
        }

        // Where he is put is where he lives from now on.
        home = { at, peek: false }
        atHome = true
        bound = 'home'
        travel.put(at)
        setCompanion({ home: { right: Math.round(window.innerWidth - at.x), top: Math.round(at.y) } })
        queue = [shakes > 5 ? 'dizzy' : 'land']
        blocked = 0
        footing()
      }
    },
    signal
  )

  /** Out of the way of whatever has come up under him, and back once his own place is free again. */
  const lookRound = (now: number) => {
    lookAt = now + LOOK_ROUND
    forgetStaleTurns(mind, now)

    if (paused || (now < edgeUntil && atHome)) {
      return
    }

    blocked = (atHome && home.peek) || !isFree(walker.at, figure) ? blocked + 1 : 0

    if (blocked >= 2) {
      blocked = 0
      const next = findHome(figure, chosen())

      if (!atHome || !near(next.at, walker.at)) {
        if (!home.peek) {
          edgeUntil = now - drivenAt < RESTLESS ? now + RESTLESS : 0
          drivenAt = now
        }

        goHome()
      }

      return
    }

    if (atHome && !near(findHome(figure, chosen()).at, walker.at)) {
      cleared += 1

      if (cleared >= 6) {
        goHome()
      }
    } else {
      cleared = 0
    }

    footing()
  }

  const settle = (next: MoveName, now: number) => {
    const move = atHome && home.peek && RESTING.has(next) ? 'peek' : next

    if (move === performer.move) {
      return
    }

    if (performer.move === 'sleep' && !still) {
      queue = ['wake']
    } else if (now - since >= DWELL || RESTING.has(performer.move)) {
      performer.play(move)
      since = now
    }
  }

  /** What to do this frame, once nothing is under way. */
  const decide = (now: number) => {
    if (now > lookAt) {
      lookRound(now)

      if (walker.gait !== 'stand') {
        return
      }
    }

    if (touch.stroking && !mind.asking) {
      settle('petted', now)

      return
    }

    if (!atHome && !paused) {
      if (isWorking(mind) || (now > legAt && !isQuietTime(mind, now) && !(legs > 0 && stroll()))) {
        goHome()

        return
      }
    } else if (!paused && !still) {
      const wish = whim(mind, now, {
        hour: new Date().getHours(),
        random: Math.random,
        wanders: $companion.get().wanders && !home.peek
      })

      if (wish === 'stroll') {
        legs = 2 + Math.floor(Math.random() * 3)
        stroll()
      } else {
        react(wish)
      }
    }

    if (walker.gait === 'stand') {
      settle(steady(mind, now, shownSession()), now)
    }
  }

  let swing = 0
  let swingSpeed = 0

  const hang = (dt: number) => {
    const { grip } = touch

    if (!grip) {
      return
    }

    // He trails behind the hand and swings from it.
    const pull = 1 - Math.exp(-24 * dt)
    walker.at.x += (grip.at.x - walker.at.x) * pull
    walker.at.y += (grip.at.y + figure.height * 0.84 - walker.at.y) * pull
    swingSpeed += ((clamp(grip.speed.x / 26, -58, 58) - swing) * 95 - swingSpeed * 7) * dt
    swing += swingSpeed * dt
    grip.speed = { x: grip.speed.x * Math.exp(-6 * dt), y: grip.speed.y * Math.exp(-6 * dt) }
  }

  const gaze = (now: number): Point => {
    if (now - pointer.at > 5) {
      return { x: 0, y: 0 }
    }

    const dx = pointer.x - walker.at.x
    const dy = pointer.y - (walker.at.y - figure.height * 0.7)
    const far = Math.hypot(dx, dy) || 1
    const pull = Math.min(1, far / 170)

    return { x: (dx / far) * pull, y: (-dy / far) * pull }
  }

  const paint = (now: number) => {
    const steadyFeet = walker.gait === 'stand' && !held
    const x = walker.at.x - (size * WIDE) / 2
    const y = walker.at.y - size * FEET
    const turn = held ? swing : walker.tumble

    root.style.transform = steadyFeet
      ? `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
      : `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`
    canvas.style.transformOrigin = held ? '50% 22%' : '50% 58%'
    canvas.style.transform = Math.abs(turn) > 0.1 ? `rotate(${turn.toFixed(1)}deg)` : ''

    if (root.dataset.move !== performer.move) {
      root.dataset.move = performer.move
    }

    renderer?.draw(performer.rig, now, LIGHT)
    drawSpecks(over, performer.specks, LIGHT_CSS)
  }

  let last = seconds()

  const live = (now: number, dt: number) => {
    if (lineUntil && now > lineUntil) {
      lineUntil = 0
      say(null)
    }

    const ended = performer.step(dt, gaze(now), walker.dir)

    if (held) {
      hang(dt)
    } else {
      swing *= Math.exp(-14 * dt)
      swingSpeed = 0

      if (walker.gait !== 'stand') {
        const { gait } = walker

        if (performer.move !== TRAVEL_MOVE[gait]) {
          performer.play(TRAVEL_MOVE[gait])
        }

        const room = {
          floor: findLedges(figure)[0]!.y,
          left: figure.width / 2,
          right: window.innerWidth - figure.width / 2
        }

        if (travel.step(dt, room)) {
          arrive(gait)
        }
      } else {
        acting &&= !ended

        if (!acting && queue.length > 0) {
          acting = true
          performer.play(queue.shift()!)
        } else if (!acting) {
          decide(now)
        }
      }
    }
  }

  /** Full speed while he does something; at rest he keeps to 60 frames. */
  const calm = () =>
    !(held || acting || walker.gait !== 'stand' || performer.specks.length > 0) &&
    (performer.move === 'sleep' || RESTING.has(performer.move))

  const dueAtRest = calmFrames()

  let handle = 0

  const frame = () => {
    handle = requestAnimationFrame(frame)
    const now = seconds()

    const due = dueAtRest(now)

    if (due || !calm()) {
      const dt = Math.min(0.05, now - last)
      last = now
      live(now, dt)
      paint(now)
    }
  }

  const closeSenses = openSenses(mind, seconds, react)

  const unlisten = $companion.listen((next, before) => {
    if (next.size !== before.size) {
      resize()
    } else if (next.home !== before.home && !next.home) {
      goHome()
    }
  })

  window.addEventListener('resize', resize, { signal })
  window.addEventListener(
    'pointermove',
    event => {
      pointer = { at: seconds(), x: event.clientX, y: event.clientY }
    },
    { passive: true, signal }
  )
  canvas.addEventListener('webglcontextlost', event => event.preventDefault(), { signal })
  canvas.addEventListener('webglcontextrestored', () => (renderer = createRobotRenderer(canvas, KIND)), { signal })

  resize()

  if (still) {
    const pose = () => {
      const now = seconds()
      live(now, 0.05)

      for (let step = 0; step < 40; step += 1) {
        performer.step(0.05, { x: 0, y: 0 }, 0)
      }

      performer.specks = []
      paint(now)
    }

    pose()
    handle = window.setInterval(pose, 1000)
  } else {
    queue = ['wave']
    handle = requestAnimationFrame(frame)
  }

  return {
    hold: on => {
      paused = on
    },
    stop: () => {
      if (still) {
        window.clearInterval(handle)
      } else {
        cancelAnimationFrame(handle)
      }

      ending.abort()
      closeSenses()
      unlisten()
      renderer?.dispose()
      say(null)
    }
  }
}
