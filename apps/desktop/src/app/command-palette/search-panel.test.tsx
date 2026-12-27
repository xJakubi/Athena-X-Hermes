import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { onReleaseTypingFocus } from '@/components/ui/keyboard-first'
import type * as HermesApi from '@/hermes'
import { $commandPaletteOpen, closeCommandPalette, openCommandPalettePage } from '@/store/command-palette'
import { stubMenuDomApis } from '@/test/jsdom'

import { CommandPalette } from './index'

const theme = vi.hoisted(() => ({
  availableThemes: [{ description: '', label: 'Nous', name: 'nous' }],
  clearThemePreview: vi.fn(),
  mode: 'dark',
  previewTheme: vi.fn(),
  resolvedMode: 'dark',
  setMode: vi.fn(),
  setTheme: vi.fn(),
  themeName: 'nous'
}))

vi.mock('@/hermes', async importOriginal => ({
  ...(await importOriginal<typeof HermesApi>()),
  getHermesConfigRecord: vi.fn(async () => ({})),
  listAllProfileSessions: vi.fn(async () => ({ limit: 200, offset: 0, sessions: [], total: 0 }))
}))
vi.mock('@/themes/context', () => ({ useTheme: () => theme }))
vi.mock('../settings/use-settings-search', () => ({
  useSettingsSearchCatalog: () => ({
    configEntries: [],
    credentialEntries: [],
    pluginEntries: [],
    settingEntries: [],
    subpageEntries: []
  })
}))

stubMenuDomApis()

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

beforeEach(() => {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CommandPalette />
      </MemoryRouter>
    </QueryClientProvider>
  )
})

afterEach(() => {
  cleanup()
  closeCommandPalette()
  client.clear()
  vi.clearAllMocks()
})

const open = () => act(() => $commandPaletteOpen.set(true))
const field = () => screen.getByRole<HTMLInputElement>('combobox')

describe('the search panel', () => {
  it('is a named dialog at the left edge that takes the first letter at once', () => {
    open()

    const panel = screen.getByRole('dialog', { name: 'Command palette' })
    expect(panel.className).toContain('left-0')
    expect(panel.className).toContain('inset-y-0')
    // Without it the titlebar's drag band swallows clicks on the field.
    expect(panel.className).toContain('[-webkit-app-region:no-drag]')
    expect(window.document.activeElement).toBe(field())

    fireEvent.change(field(), { target: { value: 'set' } })
    expect(field().value).toBe('set')
  })

  it('closes on Escape and hands the keyboard back to where he was typing', async () => {
    const release = vi.fn()
    const stop = onReleaseTypingFocus(release)
    open()
    fireEvent.keyDown(field(), { key: 'Escape' })

    expect($commandPaletteOpen.get()).toBe(false)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(release).toHaveBeenCalled()
    stop()
  })

  it('closes on a click outside', async () => {
    open()
    // Radix listens from the next task on.
    await act(() => new Promise(resolve => setTimeout(resolve, 10)))
    fireEvent.pointerDown(window.document.querySelector('.search-dim')!, { button: 0, pointerType: 'mouse' })
    fireEvent.click(window.document.querySelector('.search-dim')!)

    await waitFor(() => expect($commandPaletteOpen.get()).toBe(false))
  })

  it('steps out of a page with Backspace on an empty field', () => {
    act(() => openCommandPalettePage('color-mode'))
    expect(screen.getByRole('button', { name: /Back/ })).toBeTruthy()

    fireEvent.keyDown(field(), { key: 'Backspace' })
    expect(screen.queryByRole('button', { name: /Back/ })).toBeNull()
    expect($commandPaletteOpen.get()).toBe(true)
  })

  it('moves the highlight with the arrow keys and previews what it lands on', async () => {
    act(() => openCommandPalettePage('color-mode'))

    const chosen = () => screen.getByRole('option', { selected: true }).textContent
    await waitFor(() => expect(chosen()).toBe('Light'))
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    await waitFor(() => expect(chosen()).toBe('Dark'))
    expect(theme.previewTheme).toHaveBeenLastCalledWith('nous', 'dark')
  })
})
