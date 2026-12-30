import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ejectLocalModel, loadLocalModel } from '@/hermes'
import { clearNotifications } from '@/store/notifications'
import type { LocalModelsStatus } from '@/types/hermes'

import { OwnModelButton } from './local-server-button'
import { $ownPresses, ownModel } from './own-model'

vi.mock('@/hermes', async original => ({
  ...(await original<object>()),
  ejectLocalModel: vi.fn(async () => ({ ok: true })),
  loadLocalModel: vi.fn(async () => ({ ok: true }))
}))

// The tests have no connection an owner could belong to.
vi.mock('@/store/local-runtime-jobs', async original => ({
  ...(await original<object>()),
  localModelsRequestScope: (owner: object) => owner,
  refreshLocalModels: vi.fn()
}))

const status = (changes: Partial<LocalModelsStatus> = {}) =>
  ({
    loaded_models: {},
    models: [{ id: 'tiny', size_bytes: 1, size_label: '1 B' }],
    server_base_url: null,
    ...changes
  }) as LocalModelsStatus

const owner = { connectionId: null, profile: 'default' }

const show = (now: LocalModelsStatus | undefined, model = 'tiny') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OwnModelButton engine={{ owner, status: now }} model={model} />
    </QueryClientProvider>
  )

beforeEach(() => $ownPresses.set({}))

afterEach(() => {
  cleanup()
  clearNotifications()
  vi.clearAllMocks()
})

describe('a model Hermes runs itself', () => {
  it('follows the engine from off to loading to running', () => {
    expect(ownModel(status(), 'tiny')?.state).toBe('stopped')
    expect(ownModel(status({ loaded_models: { tiny: 'loading' } }), 'tiny')).toMatchObject({
      percent: 0,
      state: 'starting'
    })
    expect(
      ownModel(status({ loading: { tiny: { percent: 100, stage: 'text_model', value: 1 } } }), 'tiny')
    ).toMatchObject({ percent: 99, state: 'starting' })
    expect(ownModel(status({ loaded_models: { tiny: 'loaded' } }), 'tiny')).toMatchObject({
      percent: 100,
      state: 'ready'
    })
  })

  it('believes a click until the engine answers it, but not for ever', () => {
    const press = { at: 1_000, state: 'starting' as const }
    expect(ownModel(status(), 'tiny', press, 2_000)?.state).toBe('starting')
    expect(ownModel(status(), 'tiny', press, 600_000)?.state).toBe('stopped')
    const stop = { at: 1_000, state: 'stopping' as const }
    expect(ownModel(status({ loaded_models: { tiny: 'loaded' } }), 'tiny', stop, 2_000)?.state).toBe('stopping')
    expect(ownModel(status(), 'tiny', stop, 2_000)?.state).toBe('stopped')
  })

  it('has no button before it is downloaded', () => {
    show(status(), 'other')
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    show(undefined)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('loads with one click and shows it at once', async () => {
    show(status())
    expect(screen.getByRole('button').textContent).toBe('Start')
    await act(async () => void fireEvent.click(screen.getByRole('button')))
    expect(loadLocalModel).toHaveBeenCalledWith('tiny', expect.objectContaining({ profile: 'default' }))
    expect(screen.getByRole('button').dataset.state).toBe('starting')
    await act(async () => void fireEvent.click(screen.getByRole('button')))
    expect(loadLocalModel).toHaveBeenCalledOnce()
    expect(ejectLocalModel).not.toHaveBeenCalled()
  })

  it('calls the loading off, also before the engine has taken the order', async () => {
    vi.useFakeTimers()

    try {
      let taken = (_: { ok: boolean }) => {}
      vi.mocked(loadLocalModel).mockReturnValueOnce(new Promise(resolve => (taken = resolve)))
      show(status())
      fireEvent.click(screen.getByRole('button'))
      await act(() => vi.advanceTimersByTimeAsync(1_500))
      expect(screen.getByRole('button').dataset.state).toBe('starting')
      fireEvent.click(screen.getByRole('button'))
      await act(() => vi.advanceTimersByTimeAsync(10))
      expect(screen.getByRole('button').dataset.state).toBe('stopped')
      expect(ejectLocalModel).not.toHaveBeenCalled()
      await act(async () => taken({ ok: true }))
      expect(ejectLocalModel).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes it out of memory, and goes back when that fails', async () => {
    vi.mocked(ejectLocalModel).mockRejectedValueOnce(new Error('busy'))
    show(status({ loaded_models: { tiny: 'loaded' } }))
    await act(async () => void fireEvent.click(screen.getByRole('button')))
    expect(ejectLocalModel).toHaveBeenCalledOnce()
    expect(screen.getByRole('button').textContent).toBe('Stop')
  })
})
