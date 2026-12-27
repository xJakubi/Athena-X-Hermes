import { describe, expect, it } from 'vitest'

import { nextGlass } from './image-glass'

describe('nextGlass', () => {
  const job = { id: 'a' }
  const making = nextGlass(null, job, 'old')!

  it('goes up with the job and stays the same while it runs', () => {
    expect(making).toMatchObject({ id: 'a', phase: 'making' })
    expect(nextGlass(making, job, 'old')).toBe(making)
  })

  it('opens on the new picture', () => {
    expect(nextGlass(making, null, 'new')).toMatchObject({ made: 'new', phase: 'finishing' })
  })

  it('goes dark when the job ended without one', () => {
    expect(nextGlass(making, null, 'old')).toMatchObject({ made: null, phase: 'dark' })
    expect(nextGlass(nextGlass(null, job, null), null, null)?.phase).toBe('dark')
  })

  it('starts over for the next job, also while the last glass still opens', () => {
    const finishing = nextGlass(making, null, 'new')

    expect(nextGlass(finishing, { id: 'b' }, 'new')).toMatchObject({ before: 'new', phase: 'making' })
  })

  it('is not there when nothing was made', () => {
    expect(nextGlass(null, null, 'old')).toBeNull()
  })
})
