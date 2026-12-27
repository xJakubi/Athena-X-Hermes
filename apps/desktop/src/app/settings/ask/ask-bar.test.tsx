import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $companion, setCompanion } from '@/app/companion/companion-store'
import type * as HermesApi from '@/hermes'
import { getHermesConfigRecord, saveHermesConfig } from '@/hermes'
import { queryClient } from '@/lib/query-client'
import { $chatTextScale, setChatTextScale } from '@/store/chat-text-scale'
import { $commandPaletteOpen } from '@/store/command-palette'
import { $hapticsMuted, setHapticsMuted } from '@/store/haptics'
import { $nativeNotifyPrefs, setNativeNotifyEnabled } from '@/store/native-notifications'
import { $shellChoice } from '@/store/shell-variant'
import { stubMenuDomApis } from '@/test/jsdom'

import { hermesConfigKey } from '../../hooks/use-config-record'

import { AskBar } from './ask-bar'
import { ASK_COPY } from './ask-copy'
import type { AskSetting } from './ask-entries'

vi.mock('@/hermes', async importOriginal => ({
  ...(await importOriginal<typeof HermesApi>()),
  getEnvVars: vi.fn(async () => ({})),
  getGlobalModelInfo: vi.fn(async () => ({ model: 'claude-opus-4-1', provider: 'anthropic' })),
  getHermesConfigRecord: vi.fn(async () => ({ display: { resume_last_session: true, show_reasoning: true } })),
  getHermesConfigSchema: vi.fn(async () => ({ fields: { 'display.show_reasoning': { type: 'boolean' } } })),
  saveHermesConfig: vi.fn(async () => ({ ok: true }))
}))

stubMenuDomApis()

const openPage = vi.fn()
const pages: AskSetting[] = [
  { hint: 'The model new chats start with.', id: 'page:models', name: 'Models', open: openPage, page: 'Settings' }
]

function Where() {
  const { pathname, search } = useLocation()

  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function renderBar() {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <QueryClientProvider client={queryClient}>
        <AskBar pages={pages} />
        <button type="button">elsewhere</button>
        <Where />
      </QueryClientProvider>
    </MemoryRouter>
  )
}

const bar = () => screen.getByRole<HTMLInputElement>('textbox', { name: ASK_COPY.ask })
const ask = (text: string) => fireEvent.change(bar(), { target: { value: text } })
const cards = () => [...window.document.querySelectorAll<HTMLElement>('.ask-card')]
const card = (name: string) => screen.getByText(name, { selector: 'strong' }).closest<HTMLElement>('.ask-card')!

beforeEach(() => {
  $shellChoice.set(true)
  $commandPaletteOpen.set(false)
  setChatTextScale(110)
  setHapticsMuted(false)
  setNativeNotifyEnabled(true)
  setCompanion({ shown: true, size: 'medium', wanders: true })
  openPage.mockClear()
  vi.mocked(saveHermesConfig).mockClear()
  vi.mocked(saveHermesConfig).mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  queryClient.clear()
  $shellChoice.set(null)
})

describe('the ask bar', () => {
  it('has the focus, and says nothing until it is asked', () => {
    renderBar()

    expect(window.document.activeElement).toBe(bar())
    expect(cards()).toHaveLength(0)
    expect(screen.getByText(ASK_COPY.hint)).toBeTruthy()
  })

  it('brings the text size with its control and an offer, and changes nothing on its own', () => {
    renderBar()
    ask('make the text bigger')

    const slider = within(card('Text size')).getByRole('slider', { name: 'Text size' })
    expect(slider.getAttribute('aria-valuetext')).toBe('110%')
    expect($chatTextScale.get()).toBe(110)

    fireEvent.click(screen.getByRole('button', { name: 'Make it bigger' }))
    expect($chatTextScale.get()).toBe(125)
    expect(slider.getAttribute('aria-valuetext')).toBe('125%')

    fireEvent.change(slider, { target: { value: '0' } })
    expect($chatTextScale.get()).toBe(90)
  })

  it('says so when there is nothing left to change', () => {
    setChatTextScale(175)
    renderBar()
    ask('bigger text')

    expect(within(card('Text size')).getByText('Already the biggest')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Make it bigger' })).toBeNull()
  })

  it('keeps the keyboard on the card when the pressed offer is gone', () => {
    renderBar()
    ask('stop the sounds')
    const offer = screen.getByRole('button', { name: 'Turn sounds off' })

    act(() => offer.focus())
    fireEvent.click(offer)
    expect(window.document.activeElement).toBe(screen.getByRole('switch', { name: 'Mute interface sounds' }))

    fireEvent.keyDown(window.document.activeElement!, { key: 'Escape' })
    expect(bar().value).toBe('')
    expect(window.document.activeElement).toBe(bar())
  })

  it('stops the sounds with the switch that says the opposite', () => {
    renderBar()
    ask('stop the sounds')
    fireEvent.click(screen.getByRole('button', { name: 'Turn sounds off' }))

    expect($hapticsMuted.get()).toBe(true)
    expect(screen.getByRole('switch', { name: 'Mute interface sounds' }).getAttribute('aria-checked')).toBe('true')
  })

  it('lets Wall-E sleep, by the offer or by his own switch', () => {
    renderBar()
    ask('let Wall-E sleep')
    fireEvent.click(screen.getByRole('button', { name: 'Let him rest' }))
    expect($companion.get()).toMatchObject({ shown: true, wanders: false })

    fireEvent.click(screen.getByRole('switch', { name: 'Wall-E' }))
    expect($companion.get().shown).toBe(false)
  })

  it('answers which model is in use, and opens its page', async () => {
    renderBar()
    ask('which model do I use')

    await waitFor(() => expect(card('Models').textContent).toMatch(/New chats start with .*Opus/))
    fireEvent.click(within(card('Models')).getByRole('button', { name: 'Open Models in Settings' }))
    expect(openPage).toHaveBeenCalledOnce()
  })

  it('links every card to the page of its setting', () => {
    renderBar()
    ask('turn off notifications')
    fireEvent.click(screen.getByRole('button', { name: /^Open Enable notifications in / }))

    const where = screen.getByTestId('where').textContent
    expect(where).toContain('/settings?tab=notifications')
    expect(where).toContain('setting=notifications.enable-all')
    expect($nativeNotifyPrefs.get().enabled).toBe(true)
  })

  it('writes a config switch at once and puts it back when saving fails', async () => {
    renderBar()
    ask('hide the thinking')

    await screen.findByRole('button', { name: 'Hide thinking' })
    const name = cards()[0]!.querySelector('[role=switch]')!.getAttribute('aria-label')!
    const control = () => screen.getByRole('switch', { name })
    expect(control().getAttribute('aria-checked')).toBe('true')

    let fail = (_: Error) => {}

    vi.mocked(saveHermesConfig).mockReturnValueOnce(new Promise((_, reject) => void (fail = reject)))
    fireEvent.click(screen.getByRole('button', { name: 'Hide thinking' }))
    await waitFor(() => expect(control().getAttribute('aria-checked')).toBe('false'))
    fail(new Error('offline'))
    expect(vi.mocked(saveHermesConfig).mock.calls[0]?.[0]).toEqual({ display: { show_reasoning: false } })
    await waitFor(() => expect(control().getAttribute('aria-checked')).toBe('true'))
    expect(queryClient.getQueryData(hermesConfigKey())).toMatchObject({ display: { show_reasoning: true } })
  })

  it('reads the config once, and not again for every card that shows it', async () => {
    renderBar()
    ask('hide the thinking')
    await screen.findByRole('button', { name: 'Hide thinking' })
    const reads = vi.mocked(getHermesConfigRecord).mock.calls.length

    await act(() => new Promise(resolve => setTimeout(resolve, 150)))
    expect(vi.mocked(getHermesConfigRecord).mock.calls.length).toBe(reads)
    expect(screen.getByRole('button', { name: 'Hide thinking' })).toBeTruthy()
  })

  it('shows three settings at most and says when none fits', () => {
    renderBar()
    ask('sound')
    expect(cards()).toHaveLength(3)

    ask('write me a poem about cats')
    expect(cards()).toHaveLength(0)
    expect(screen.getByText(ASK_COPY.nothing)).toBeTruthy()

    ask('make the')
    expect(screen.queryByText(ASK_COPY.nothing)).toBeNull()
  })

  it('leads from the bar to the first offer with Enter, and changes nothing by it', () => {
    renderBar()
    ask('make the text bigger')
    fireEvent.keyDown(bar(), { key: 'Enter' })

    expect(window.document.activeElement).toBe(screen.getByRole('button', { name: 'Make it bigger' }))
    expect($chatTextScale.get()).toBe(110)
  })

  it('clears with Escape first and leaves the second Escape to the page', () => {
    const onEscape = vi.fn((event: KeyboardEvent) => event.defaultPrevented)
    window.addEventListener('keydown', onEscape)
    renderBar()
    ask('make the text bigger')

    fireEvent.keyDown(bar(), { key: 'Escape' })
    expect(bar().value).toBe('')
    expect(onEscape).toHaveLastReturnedWith(true)

    fireEvent.keyDown(bar(), { key: 'Escape' })
    expect(onEscape).toHaveLastReturnedWith(false)
    window.removeEventListener('keydown', onEscape)
  })

  it('takes letters typed anywhere on the page, but not from under a dialog', () => {
    renderBar()
    const elsewhere = screen.getByRole('button', { name: 'elsewhere' })

    act(() => elsewhere.focus())
    fireEvent.keyDown(elsewhere, { key: 't' })
    expect(bar().value).toBe('t')
    expect(window.document.activeElement).toBe(bar())

    act(() => elsewhere.focus())
    const dialog = window.document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    window.document.body.append(dialog)
    fireEvent.keyDown(elsewhere, { key: 'x' })
    dialog.remove()
    expect(bar().value).toBe('t')
  })
})

describe('without a query client', () => {
  it('still draws the bar, because nothing is loaded before the first letter', () => {
    render(
      <MemoryRouter>
        <AskBar pages={[]} />
      </MemoryRouter>
    )

    expect(bar()).toBeTruthy()
  })
})
