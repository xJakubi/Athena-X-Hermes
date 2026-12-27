// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Rivers } from './rivers'

const flows = [
  { model: 'Claude Opus 5.6', program: 'Claude Code', project: 'a folder with a very long name', usd: 900 },
  { model: 'Claude Fable 5.2', program: 'Hermes', project: 'relay', usd: 300 }
]

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect() {}
      observe() {}
      unobserve() {}
    }
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  // No WebGL here: the names and the table have to stand without the picture.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Rivers', () => {
  it('names every node in text, with its amount and its full name to read', () => {
    render(<Rivers flows={flows} format={usd => `€${usd}`} />)
    const projects = within(screen.getByRole('list', { name: 'Projects' })).getAllByRole('listitem')

    expect(projects.map(item => item.textContent)).toEqual(['a folder with a very long name €900', 'relay €300'])
    expect(projects[0]!.title).toBe('a folder with a very long name, €900')
    expect(within(screen.getByRole('list', { name: 'Programs' })).getAllByRole('listitem')).toHaveLength(2)
  })

  it('has a table of every flow for those who cannot see the picture', () => {
    render(<Rivers flows={flows} format={usd => `€${usd}`} />)
    const rows = within(screen.getByRole('table')).getAllByRole('row')

    expect(rows).toHaveLength(3)
    expect(rows[1]!.textContent).toBe('Claude CodeClaude Opus 5.6a folder with a very long name€900')
  })

  it('marks the node under the pointer until the pointer leaves', () => {
    render(<Rivers flows={flows} format={usd => `€${usd}`} />)
    const relay = screen.getByTitle('relay, €300')
    const host = relay.closest('.usage-river')!
    const at = (name: string) => Number.parseFloat(relay.style.getPropertyValue(name))
    fireEvent.pointerMove(host, { clientX: at('--x'), clientY: at('--y') })
    expect(relay.dataset.hot).toBe('true')
    fireEvent.pointerLeave(host)
    expect(relay.dataset.hot).toBeUndefined()
  })
})
