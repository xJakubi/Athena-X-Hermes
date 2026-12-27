export interface GlassState {
  /** The newest record when the job began: if there is a newer one at its end, the job made it. */
  before: null | string
  id: string
  /** The record that came out of it. */
  made: null | string
  phase: 'dark' | 'finishing' | 'gone' | 'making'
}

/** The glass follows the job: up while it runs, then it clears on the new picture or, when there is none, just goes. */
export function nextGlass(
  glass: null | GlassState,
  job: { id: string } | null,
  newest: null | string
): null | GlassState {
  if (job) {
    return glass?.id === job.id ? glass : { before: newest, id: job.id, made: null, phase: 'making' }
  }

  if (glass?.phase !== 'making') {
    return glass
  }

  return newest === glass.before ? { ...glass, phase: 'dark' } : { ...glass, made: newest, phase: 'finishing' }
}
