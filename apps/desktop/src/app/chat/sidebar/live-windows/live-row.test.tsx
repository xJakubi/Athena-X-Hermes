import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { type ComponentProps, StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $apiRequestScope } from '@/api/client'
import { StableNavigateProvider } from '@/app/stable-navigate'
import { RootTooltipProvider } from '@/components/ui/tooltip'
import { emitGatewayEvent } from '@/contrib/events'
import { createClientSessionState } from '@/lib/chat-runtime'
import { $activeGatewayProfile } from '@/store/profile'
import { $sessions } from '@/store/session'
import { clearAllSessionStates, publishSessionState } from '@/store/session-states'
import { $subagentsBySession, upsertSubagent } from '@/store/subagents'
import { makeCwdSession } from '@/test/session-info'

import { moveRowFocus } from '../row-focus'
import { SimplifiedSessionList } from '../simplified-session-list'

import { heightToCome } from './heights'

const openSessionInNewWindow = vi.hoisted(() => vi.fn())

vi.mock('@/store/windows', async original => ({ ...(await original<object>()), openSessionInNewWindow }))

const noop = () => {}
const none: ReadonlySet<string> = new Set()

const chat = (id: string) =>
  makeCwdSession('/w', { connection_id: 'local', id, profile: 'default', title: `Chat ${id}` })

const chats = [chat('one'), chat('two')]

const list = (changes: Partial<ComponentProps<typeof SimplifiedSessionList>> = {}) => (
  <MemoryRouter>
    <StableNavigateProvider>
      <RootTooltipProvider>
        <div onKeyDown={moveRowFocus}>
          <SimplifiedSessionList
            activeSessionId={null}
            ambiguousIds={none}
            onArchiveSession={noop}
            onBranchSession={noop}
            onDeleteSession={noop}
            onResumeSession={noop}
            onUpdate={noop}
            pinnedIds={none}
            sessions={chats}
            {...changes}
          />
        </div>
      </RootTooltipProvider>
    </StableNavigateProvider>
  </MemoryRouter>
)

const busy = (id: string, working = true) =>
  publishSessionState(`rt-${id}`, { ...createClientSessionState(id), busy: working })

const emit = (type: string, id: string, payload: object = {}, extra: object = {}) =>
  emitGatewayEvent({ payload, session_id: `rt-${id}`, type, ...extra } as never)

const agent = (id: string, name: string, type = 'subagent.start', payload: object = {}) => {
  const event = { child_session_id: `child-${name}`, goal: `Goal ${name}`, status: 'running', subagent_id: name }
  upsertSubagent(`rt-${id}`, { ...event, ...payload }, true, type)
}

const blocks = () => [...document.querySelectorAll<HTMLElement>('[data-slot="live-windows"]')]
const block = () => blocks()[0]!
const agents = () => [...document.querySelectorAll<HTMLElement>('.live-agent')]
const own = () => document.querySelector('.live-own')?.textContent

beforeEach(() => {
  // Motion off: heights and words are there at once, so a test reads what it will come to.
  document.documentElement.setAttribute('data-renderer-animations-paused', '')
  $apiRequestScope.set({ connectionId: 'local', profile: 'default' })
  $activeGatewayProfile.set('default')
  $sessions.set(chats)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-renderer-animations-paused')
  clearAllSessionStates()
  $subagentsBySession.set({})
  $sessions.set([])
  $apiRequestScope.set({ connectionId: null, profile: null })
  openSessionInNewWindow.mockReset()
})

describe('live windows under a chat', () => {
  it('open when the chat starts to work and show its own step from real events', async () => {
    render(list())
    expect(blocks()).toHaveLength(0)

    act(() => {
      busy('one')
      emit('message.start', 'one')
      emit('tool.start', 'one', { context: 'src/shop/cart.ts', name: 'read_file', tool_id: 't1' })
    })

    await waitFor(() => expect(own()).toBe('Filescart.ts'))
    expect(blocks()).toHaveLength(1)
    expect(block().closest<HTMLElement>('[data-session-key]')?.dataset.sessionKey).toContain('one')
    expect(Number.parseFloat(block().style.height)).toBeGreaterThan(20)
  })

  it('take nothing from another chat, nor from events that are only replayed', async () => {
    render(list())
    act(() => {
      busy('one')
      emit('message.start', 'one')
      emit('tool.start', 'two', { context: 'npm test', name: 'terminal', tool_id: 't1' })
      emit('tool.start', 'one', { context: 'npm run old', name: 'terminal', tool_id: 't2' }, { replayed: true })
    })

    await waitFor(() => expect(own()).toBe('Waiting for the model'))
  })

  it('show four agents and count the rest', async () => {
    render(list())
    act(() => {
      busy('one')
      ;['a', 'b', 'c', 'd', 'e', 'f', 'g'].forEach(name => agent('one', name))
    })

    await waitFor(() => expect(agents()).toHaveLength(4))
    expect(document.querySelector('.live-more')?.textContent).toBe('and 3 more')
  })

  it("stay for agents that go on after the chat's own turn", async () => {
    render(list())
    act(() => {
      agent('one', 'a')
      busy('one', false)
    })

    await waitFor(() => expect(agents()).toHaveLength(1))
    expect(own()).toBeUndefined()
  })

  it('fold away when the work is done', async () => {
    render(list())
    act(() => {
      busy('one')
      agent('one', 'a')
    })
    await waitFor(() => expect(agents()).toHaveLength(1))

    act(() => {
      agent('one', 'a', 'subagent.complete', { status: 'completed', summary: 'ok' })
      busy('one', false)
    })
    await waitFor(() => expect(agents()[0]?.textContent).toContain('Done'))
    await waitFor(() => expect(blocks()).toHaveLength(0), { timeout: 4000 })
  })

  it("open an agent's own chat to watch, without taking the focus", async () => {
    render(list())
    act(() => {
      busy('one')
      agent('one', 'a')
    })
    await waitFor(() => expect(agents()).toHaveLength(1))

    // Not cancelled, the browser would move the focus from the message box to the window.
    expect(fireEvent.mouseDown(agents()[0]!)).toBe(false)
    fireEvent.click(agents()[0]!)

    expect(openSessionInNewWindow).toHaveBeenCalledExactlyOnceWith('child-a', { parentSessionId: 'one', watch: true })
  })

  it('open the chat itself from its own step, as its row does', async () => {
    const onResumeSession = vi.fn()
    render(list({ onResumeSession }))
    act(() => busy('one'))
    await waitFor(() => expect(own()).toBeTruthy())

    fireEvent.click(document.querySelector('.live-own')!)

    expect(onResumeSession).toHaveBeenCalledExactlyOnceWith('one', chats[0])
  })

  it('stay out of the way of the arrow keys and of Tab', async () => {
    render(list())
    act(() => {
      busy('one')
      agent('one', 'a')
    })
    await waitFor(() => expect(agents()).toHaveLength(1))

    const first = screen.getByRole('button', { name: /^Chat one/ })
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })

    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Chat two/ }))
    expect(agents()[0]!.tabIndex).toBe(-1)
  })

  it('do not open for a chat whose id is in use on two machines', async () => {
    render(list({ ambiguousIds: new Set(['one']) }))
    act(() => {
      busy('one')
      busy('two')
    })

    await waitFor(() => expect(blocks()).toHaveLength(1))
    expect(block().closest<HTMLElement>('[data-session-key]')?.dataset.sessionKey).toContain('two')
  })

  it('stand at full height at once in a row that scrolls back into the list, in strict mode too', () => {
    document.documentElement.removeAttribute('data-renderer-animations-paused')
    busy('one')
    agent('one', 'a')
    render(<StrictMode>{list()}</StrictMode>)

    expect(agents()).toHaveLength(1)
    expect(block().style.height).toBe('74px')
    expect(heightToCome(document.body)).toBe(0)
  })

  it('tell the list the height to come while they move', async () => {
    document.documentElement.removeAttribute('data-renderer-animations-paused')
    // They only move where somebody can see it, and the browser is who says so.
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private readonly tell: (changes: { isIntersecting: boolean }[]) => void) {}
        disconnect() {}
        observe() {
          this.tell([{ isIntersecting: true }])
        }
        unobserve() {}
      }
    )
    render(list())
    act(() => {
      busy('one')
      agent('one', 'a')
    })
    await waitFor(() => expect(agents()).toHaveLength(1))

    const height = () => Number.parseFloat(block().style.height || '0')

    expect(height()).toBeLessThan(74)
    expect(height() + heightToCome(document.body)).toBe(74)
    await waitFor(() => expect(height()).toBe(74), { timeout: 3000 })
    expect(heightToCome(document.body)).toBe(0)
  })

  it('stand at their height at once where nobody sees them', async () => {
    document.documentElement.removeAttribute('data-renderer-animations-paused')
    render(list())
    act(() => {
      busy('one')
      agent('one', 'a')
    })
    await waitFor(() => expect(agents()).toHaveLength(1))
    expect(block().style.height).toBe('74px')
  })
})
