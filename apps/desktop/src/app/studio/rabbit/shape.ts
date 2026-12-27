/** The mark: a rabbit of which only the ears and the eyes are there. Everything that shows it draws these points: the
 *  shader, the flat fallback and the app icon (hermes-custom/dev/make_rabbit_icon.py reads this file). */
export type Point = readonly [number, number]

/** His left side as we see it is the mirror of these. The middle of the face is 0, 0 and y points down. */
export const EAR: readonly Point[] = [
  [0.135, -0.03],
  [0.4502, -1],
  [0.5802, -0.52],
  [0.4874, -0.2506],
  [0.3678, -0.1759],
  [0.4822, -0.508],
  [0.4341, -0.6853],
  [0.2432, -0.0976]
]

export const EYE: readonly Point[] = [
  [0.135, 0.375],
  [0.505, 0.145],
  [0.42, 0.3],
  [0.165, 0.43]
]

export const mirrored = (shape: readonly Point[]): Point[] => shape.map(([x, y]) => [-x, y])

/** What a picture of him at rest shows, in the units above: left, top, side. */
export const FRAME = { left: -0.893, side: 1.786, top: -1.154 } as const
