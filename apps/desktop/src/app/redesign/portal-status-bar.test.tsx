import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { STATUSBAR_WAITING, type StatusbarItem } from '@/app/shell/statusbar-controls'
import { $browserShortViewport, $virtualKeyboardOpen } from '@/lib/browser-viewport'
import { ESCAPE_PRIORITY, isTopEscapeLayer } from '@/lib/escape-layers'
import { setInterfaceMode } from '@/store/interface-mode'
import { setPortalStatusBarOpen } from '@/store/portal-status-bar'
import { $shellChoice } from '@/store/shell-variant'
import { $statusbarHiddenIds, $statusbarOrder } from '@/store/statusbar-prefs'
import { stubMenuDomApis, stubResizeObserver } from '@/test/jsdom'

import {
  PortalStatusBar,
  PortalStatusBarItems,
  PortalSystemStatus,
  statusBarItems,
  systemStatusItems
} from './portal-status-bar'

const item = (id: string, extra: Partial<StatusbarItem> = {}): StatusbarItem => ({ id, label: id, ...extra })

const BAR = [
  item('command-center'),
  item('workspace-cwd'),
  item('gateway-health'),
  item('agents'),
  item('context-usage', { label: STATUSBAR_WAITING, toggleLabel: 'Context usage' }),
  item('cache-hit-rate', { toggleLabel: 'Cache hit rate' }),
  item('session-timer', { hidden: true }),
  item('approval-mode', { toggleLabel: 'Approval mode' }),
  item('terminal'),
  item('version-client'),
  item('some-plugin:item')
]

const PLUGINS = new Set(['some-plugin:item'])

const ids = (items: readonly StatusbarItem[]) => items.map(entry => entry.id)

describe('the redesign’s split of the statusbar', () => {
  it('puts the chat’s readouts on the bar, workspace first, then plugins’, without the app version or waiting or hidden ones', () => {
    expect(ids(statusBarItems(BAR, PLUGINS))).toEqual([
      'workspace-cwd',
      'cache-hit-rate',
      'approval-mode',
      'some-plugin:item'
    ])
  })

  it('includes Nous Portal plan-usage, prompt-cache, and system-resources on the bar in bar order', () => {
    const withReadouts = [
      ...BAR,
      item('prompt-cache', { label: 'Cache live · 4m', toggleLabel: 'Prompt cache' }),
      item('plan-usage', { label: 'Today 42%', toggleLabel: 'Plan usage' }),
      item('system-resources', { label: 'GPU 34%', toggleLabel: 'System resources' })
    ]

    expect(ids(statusBarItems(withReadouts, PLUGINS))).toEqual([
      'workspace-cwd',
      'cache-hit-rate',
      'prompt-cache',
      'plan-usage',
      'system-resources',
      'approval-mode',
      'some-plugin:item'
    ])
    expect(ids(systemStatusItems(withReadouts, PLUGINS, true))).toEqual(['agents', 'version-client'])
    expect(ids(systemStatusItems(withReadouts, PLUGINS, false))).toEqual(
      expect.arrayContaining(['prompt-cache', 'plan-usage', 'system-resources'])
    )
  })

  it('keeps a readout the user hid in classic off the bar', () => {
    expect(ids(statusBarItems(BAR, PLUGINS, ['cache-hit-rate', 'approval-mode']))).toEqual([
      'workspace-cwd',
      'some-plugin:item'
    ])
  })

  it('keeps everything else in the System popover, the app version included, minus what the chrome already carries', () => {
    expect(ids(systemStatusItems(BAR, PLUGINS, true))).toEqual(['agents', 'version-client'])
  })

  it('lays the chips out in the user’s saved order, the backend’s update pill still closing the bar', () => {
    const withBackend = [item('version-backend'), ...BAR]
    // Saved while the app version was still a chip: naming it does not bring it back.
    const saved = ['version-backend', 'some-plugin:item', 'approval-mode', 'workspace-cwd', 'version-client']

    expect(
      ids(statusBarItems(withBackend, PLUGINS, [], saved))
      // The order never saw the cache readout: it keeps its shipped second slot.
    ).toEqual(['some-plugin:item', 'cache-hit-rate', 'approval-mode', 'workspace-cwd', 'version-backend'])
  })

  it('closes the bar with the backend’s update pill alone, even when the user hid it', () => {
    const pills = [
      item('version-backend', { lockedVisible: true, toggleLabel: 'Backend version' }),
      item('version-client', { lockedVisible: true, toggleLabel: 'App version' }),
      ...BAR.filter(entry => entry.id !== 'version-client')
    ]

    expect(ids(statusBarItems(pills, PLUGINS, ['version-client', 'version-backend']))).toEqual([
      'workspace-cwd',
      'cache-hit-rate',
      'approval-mode',
      'some-plugin:item',
      'version-backend'
    ])
  })

  it('returns the bar’s items to the popover while it is collapsed', () => {
    expect(ids(systemStatusItems(BAR, PLUGINS, false))).toEqual([
      'workspace-cwd',
      'agents',
      'context-usage',
      'cache-hit-rate',
      'session-timer',
      'approval-mode',
      'version-client',
      'some-plugin:item'
    ])
  })
})

describe('a readout the classic bar hid', () => {
  afterEach(() => {
    cleanup()
    $statusbarHiddenIds.set([])
  })

  it('stays off the redesign’s bar', () => {
    $statusbarHiddenIds.set(['approval-mode'])

    render(
      <MemoryRouter>
        <PortalStatusBarItems contributed={PLUGINS} items={BAR} />
      </MemoryRouter>
    )

    expect(screen.queryByText('approval-mode')).toBeNull()
    expect(screen.getByText('workspace-cwd')).toBeTruthy()
  })
})

describe('a viewport the responsive CSS hides the bar on', () => {
  beforeEach(() => {
    $shellChoice.set(true)
    setInterfaceMode('advanced')
    setPortalStatusBarOpen(true)
    $statusbarHiddenIds.set([])
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    $browserShortViewport.set(false)
    $virtualKeyboardOpen.set(false)
    setInterfaceMode('simple')
    setPortalStatusBarOpen(true)
    $shellChoice.set(null)
  })

  const stubViewport = (hidden: boolean) =>
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: hidden, removeEventListener: vi.fn() }))
    )

  it('moves the bar’s readouts into the System popover', () => {
    stubViewport(true)

    render(
      <MemoryRouter>
        <PortalSystemStatus contributed={PLUGINS} items={BAR} />
      </MemoryRouter>
    )

    expect(screen.getByText('workspace-cwd')).toBeTruthy()
    expect(screen.getByText('Approval mode')).toBeTruthy()
    expect(screen.getByText('some-plugin:item')).toBeTruthy()
  })

  it('leaves them off the popover while the bar is on screen', () => {
    stubViewport(false)

    render(
      <MemoryRouter>
        <PortalSystemStatus contributed={PLUGINS} items={BAR} />
      </MemoryRouter>
    )

    expect(screen.queryByText('workspace-cwd')).toBeNull()
    expect(screen.queryByText('Approval mode')).toBeNull()
  })

  it.each([
    ['short viewport', $browserShortViewport],
    ['raised keyboard', $virtualKeyboardOpen]
  ])('moves them into the popover while a browser %s hides the bar', (_signal, hidesBar) => {
    stubViewport(false)

    render(
      <MemoryRouter>
        <PortalSystemStatus contributed={PLUGINS} items={BAR} />
      </MemoryRouter>
    )

    expect(screen.queryByText('workspace-cwd')).toBeNull()
    act(() => hidesBar.set(true))
    expect(screen.getByText('workspace-cwd')).toBeTruthy()
    expect(screen.getByText('Approval mode')).toBeTruthy()
    act(() => hidesBar.set(false))
    expect(screen.queryByText('workspace-cwd')).toBeNull()
  })
})

describe('right-clicking the redesign’s status bar', () => {
  beforeAll(() => {
    stubResizeObserver()
    stubMenuDomApis()
  })

  beforeEach(() => {
    $shellChoice.set(true)
    setInterfaceMode('advanced')
    setPortalStatusBarOpen(true)
    $statusbarHiddenIds.set([])
  })

  afterEach(() => {
    cleanup()
    $statusbarHiddenIds.set([])
    setInterfaceMode('simple')
    setPortalStatusBarOpen(true)
    $shellChoice.set(null)
  })

  /** Radix opens a ContextMenu on contextmenu after a pointerdown positions it. */
  const openContextMenu = (target: HTMLElement) => {
    fireEvent.pointerDown(target, { button: 2, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.contextMenu(target, { button: 2 })
  }

  it('hides and restores a chip from the bar’s menu, even once no chip is left', async () => {
    render(
      <MemoryRouter>
        <PortalStatusBar>
          <PortalStatusBarItems contributed={new Set()} items={[item('workspace-cwd', { toggleLabel: 'Workspace' })]} />
        </PortalStatusBar>
      </MemoryRouter>
    )

    openContextMenu(screen.getByText('workspace-cwd'))

    const row = await screen.findByRole('menuitemcheckbox', { name: 'Workspace' })
    expect(row.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(row)

    expect($statusbarHiddenIds.get()).toContain('workspace-cwd')
    expect(screen.queryByText('workspace-cwd')).toBeNull()

    // The bar is now only its toggle and the clock; right-clicking it still reaches the menu.
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menuitemcheckbox')).toBeNull())

    openContextMenu(screen.getByRole('button', { name: 'Collapse status bar' }))

    const restore = await screen.findByRole('menuitemcheckbox', { name: 'Workspace' })
    expect(restore.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(restore)

    expect($statusbarHiddenIds.get()).not.toContain('workspace-cwd')
    expect(screen.getByText('workspace-cwd')).toBeTruthy()
  })

  it('toggles a contributed item but will not hide a locked one', async () => {
    render(
      <MemoryRouter>
        <PortalStatusBar>
          <PortalStatusBarItems
            contributed={new Set(['plugin-meter', 'plugin-locked'])}
            items={[
              item('workspace-cwd', { toggleLabel: 'Workspace' }),
              item('plugin-meter', { label: 'Plugin meter', toggleLabel: 'Plugin meter' }),
              item('plugin-locked', { label: 'Update pill', toggleLabel: 'Update pill', lockedVisible: true })
            ]}
          />
        </PortalStatusBar>
      </MemoryRouter>
    )

    openContextMenu(screen.getByText('workspace-cwd'))

    const plugin = await screen.findByRole('menuitemcheckbox', { name: 'Plugin meter' })
    fireEvent.click(plugin)

    expect($statusbarHiddenIds.get()).toContain('plugin-meter')

    // Scoped to the strip: the menu is still open and repeats the label on its row.
    const strip = document.querySelector('[data-slot="portal-status-bar-items"]') as HTMLElement
    expect(within(strip).queryByText('Plugin meter')).toBeNull()

    const locked = screen.getByRole('menuitemcheckbox', { name: 'Update pill' })
    expect(locked.getAttribute('data-disabled')).not.toBeNull()
    expect(locked.getAttribute('aria-checked')).toBe('true')
  })
})

describe('the redesign’s status bar frame and its clock', () => {
  beforeEach(() => {
    $shellChoice.set(true)
    setInterfaceMode('simple')
    setPortalStatusBarOpen(true)
  })

  afterEach(() => {
    cleanup()
    setInterfaceMode('simple')
    setPortalStatusBarOpen(true)
    $shellChoice.set(null)
  })

  // The rail (contrib/wiring.tsx) hands the frame its chips only in Advanced with the bar open.
  const renderFrame = (chips = false) =>
    render(
      <MemoryRouter>
        <PortalStatusBar>
          {chips && (
            <PortalStatusBarItems
              contributed={new Set()}
              items={[item('workspace-cwd', { toggleLabel: 'Workspace' })]}
            />
          )}
        </PortalStatusBar>
      </MemoryRouter>
    )

  const frame = () => window.document.querySelector<HTMLElement>('[data-slot="portal-status-bar"]')
  const toggle = () => window.document.querySelector<HTMLElement>('[data-slot="portal-status-bar-toggle"]')

  const expectFrameEndsWithClock = () => {
    expect(frame()?.hasAttribute('data-open')).toBe(true)
    expect(frame()?.querySelectorAll('.studio-clock')).toHaveLength(1)
    expect(frame()?.lastElementChild?.matches('time.studio-clock')).toBe(true)
    expect(window.document.documentElement.hasAttribute('data-portal-status-bar')).toBe(true)
  }

  it('keeps the frame, its clock and the frame attribute in Simple mode, without the toggle', () => {
    renderFrame()

    expectFrameEndsWithClock()
    expect(toggle()).toBeNull()
    expect(frame()?.children).toHaveLength(1)
  })

  it('ends with the clock after the chips and the toggle while open in Advanced', () => {
    setInterfaceMode('advanced')
    renderFrame(true)

    expectFrameEndsWithClock()
    expect(screen.getByText('workspace-cwd')).toBeTruthy()
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true')
  })

  it('keeps the frame, its clock and the frame attribute while collapsed, with the toggle that opens it', () => {
    setInterfaceMode('advanced')
    setPortalStatusBarOpen(false)
    renderFrame()

    expectFrameEndsWithClock()
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false')
    expect(toggle()?.getAttribute('aria-label')).toBe('Open status bar')
  })

  it('renders nothing and clears the frame attribute in the classic shell', () => {
    renderFrame()
    expect(window.document.documentElement.hasAttribute('data-portal-status-bar')).toBe(true)

    act(() => $shellChoice.set(false))

    expect(frame()).toBeNull()
    expect(window.document.querySelector('.studio-clock')).toBeNull()
    expect(window.document.documentElement.hasAttribute('data-portal-status-bar')).toBe(false)
  })

  it('surfaces bar readouts inside PortalSystemStatus while Simple mode keeps the chips off the bar', () => {
    render(
      <MemoryRouter>
        <PortalSystemStatus contributed={PLUGINS} items={BAR} />
      </MemoryRouter>
    )

    expect(screen.getByText('workspace-cwd')).toBeTruthy()
    expect(screen.getByText('some-plugin:item')).toBeTruthy()
  })
})

describe('reordering the redesign’s status bar', () => {
  beforeAll(() => {
    stubResizeObserver()
    stubMenuDomApis()
  })

  beforeEach(() => {
    $shellChoice.set(true)
    setInterfaceMode('advanced')
    setPortalStatusBarOpen(true)
    $statusbarHiddenIds.set([])
    $statusbarOrder.set([])
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    $statusbarHiddenIds.set([])
    $statusbarOrder.set([])
    setInterfaceMode('simple')
    setPortalStatusBarOpen(true)
    $shellChoice.set(null)
  })

  const CHIPS = [
    item('workspace-cwd', { toggleLabel: 'Workspace' }),
    item('cache-hit-rate', { toggleLabel: 'Cache hit rate' }),
    item('approval-mode', { toggleLabel: 'Approval mode' }),
    item('version-backend', { lockedVisible: true, toggleLabel: 'Backend version' })
  ]

  // The bar portals into the body: query from the render's base element.
  let root: HTMLElement

  const chip = (id: string) => root.querySelector<HTMLElement>(`[data-status-item="${id}"]`)!

  const chipOrder = () =>
    [...root.querySelectorAll<HTMLElement>('[data-slot="portal-status-bar-chip"]')].map(chip => chip.dataset.statusItem)

  /** jsdom lays nothing out: give each chip a 60px cell in DOM order so dnd-kit can measure the row. */
  const layOutChipsInARow = () => {
    const original = Element.prototype.getBoundingClientRect

    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (!(this instanceof HTMLElement) || this.dataset.slot !== 'portal-status-bar-chip') {
        return original.call(this)
      }

      const index = [...(this.parentElement?.children ?? [])].indexOf(this)
      const left = index * 60

      return { bottom: 20, height: 20, left, right: left + 50, toJSON: () => ({}), top: 0, width: 50, x: left, y: 0 }
    })
  }

  const renderBar = (items: StatusbarItem[] = CHIPS) => {
    root = render(
      <MemoryRouter>
        <PortalStatusBar>
          <PortalStatusBarItems contributed={new Set()} items={items} />
        </PortalStatusBar>
      </MemoryRouter>
    ).baseElement
  }

  it('renders the chips in the saved order', () => {
    $statusbarOrder.set(['approval-mode', 'workspace-cwd', 'cache-hit-rate'])
    renderBar()

    expect(chipOrder()).toEqual(['approval-mode', 'workspace-cwd', 'cache-hit-rate', 'version-backend'])
  })

  it('moves a chip with the keyboard and remembers it', async () => {
    layOutChipsInARow()
    renderBar()

    const workspace = chip('workspace-cwd')

    expect(workspace.getAttribute('aria-roledescription')).toBe('sortable')
    expect(workspace.tabIndex).toBe(0)

    workspace.focus()
    fireEvent.keyDown(workspace, { code: 'Space', key: ' ' })
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    fireEvent.keyDown(workspace, { code: 'ArrowRight', key: 'ArrowRight' })
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    fireEvent.keyDown(workspace, { code: 'Space', key: ' ' })

    await waitFor(() =>
      expect(chipOrder()).toEqual(['cache-hit-rate', 'workspace-cwd', 'approval-mode', 'version-backend'])
    )
    expect($statusbarOrder.get().slice(0, 2)).toEqual(['cache-hit-rate', 'workspace-cwd'])
  })

  it('keeps the backend’s update pill out of the sortable row', () => {
    renderBar()

    const pill = chip('version-backend')

    expect(pill.hasAttribute('aria-roledescription')).toBe(false)
    expect(pill.hasAttribute('tabindex')).toBe(false)
  })

  it('leaves a chip’s own click and keys to the chip', async () => {
    const onSelect = vi.fn()

    // Laid out, so a chip lifted by mistake would really move and show up in the order.
    layOutChipsInARow()
    renderBar([item('workspace-cwd', { onSelect, toggleLabel: 'Workspace', variant: 'action' }), ...CHIPS.slice(1)])

    const button = screen.getByRole('button', { name: 'workspace-cwd' })

    fireEvent.pointerDown(button, { button: 0, isPrimary: true, pointerType: 'mouse' })
    fireEvent.pointerUp(button, { button: 0, isPrimary: true, pointerType: 'mouse' })
    fireEvent.click(button)
    expect(onSelect).toHaveBeenCalledTimes(1)

    // Space on the chip's own button belongs to the button, not a lift of the chip around it.
    button.focus()
    const settle = () =>
      act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0))
      })

    fireEvent.keyDown(button, { code: 'Space', key: ' ' })
    await settle()
    fireEvent.keyDown(button, { code: 'ArrowRight', key: 'ArrowRight' })
    await settle()
    fireEvent.keyDown(button, { code: 'Space', key: ' ' })
    await settle()

    expect($statusbarOrder.get()).toEqual([])
    expect(chipOrder()[0]).toBe('workspace-cwd')
  })

  it('puts the shipped order back from the bar’s menu, leaving show/hide alone', async () => {
    $statusbarOrder.set(['approval-mode', 'workspace-cwd', 'cache-hit-rate'])
    $statusbarHiddenIds.set(['cache-hit-rate'])
    renderBar()

    const target = screen.getByText('workspace-cwd')

    fireEvent.pointerDown(target, { button: 2, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.contextMenu(target, { button: 2 })

    const reset = await screen.findByRole('menuitem', { name: 'Reset order' })

    expect(reset.hasAttribute('data-disabled')).toBe(false)
    fireEvent.click(reset)

    expect($statusbarOrder.get()).toEqual([])
    expect($statusbarHiddenIds.get()).toEqual(['cache-hit-rate'])
    expect(chipOrder()).toEqual(['workspace-cwd', 'approval-mode', 'version-backend'])
    expect(screen.getByRole('menuitem', { name: 'Reset order' }).hasAttribute('data-disabled')).toBe(true)
  })

  const MENU_CHIPS = [
    item('workspace-cwd', {
      menuItems: [
        { id: 'home', label: 'Home' },
        { id: 'other', label: 'Other project' }
      ],
      toggleLabel: 'Workspace',
      variant: 'menu'
    }),
    item('approval-mode', {
      menuItems: [{ id: 'smart', label: 'Smart' }],
      toggleLabel: 'Approval mode',
      variant: 'menu'
    }),
    item('version-backend', { lockedVisible: true, toggleLabel: 'Backend version' })
  ]

  const press = (target: Element | Document, type: 'pointerDown' | 'pointerMove' | 'pointerUp', clientX: number) =>
    fireEvent[type](target, { button: 0, clientX, clientY: 10, isPrimary: true, pointerId: 1, pointerType: 'mouse' })

  const settleMove = () =>
    act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20))
    })

  const menuTrigger = (id: string) => chip(id).querySelector<HTMLButtonElement>('button')!

  it('drags a menu chip without opening its menu, and still opens it on a plain click', async () => {
    layOutChipsInARow()
    renderBar(MENU_CHIPS)

    const trigger = menuTrigger('workspace-cwd')

    press(trigger, 'pointerDown', 25)
    press(root.ownerDocument, 'pointerMove', 40)
    await settleMove()
    press(root.ownerDocument, 'pointerMove', 95)
    await settleMove()

    expect(chip('workspace-cwd').hasAttribute('data-dragging')).toBe(true)
    expect(trigger.getAttribute('data-state')).toBe('closed')

    press(root.ownerDocument, 'pointerUp', 95)
    await settleMove()

    expect(chipOrder()).toEqual(['approval-mode', 'workspace-cwd', 'version-backend'])
    expect($statusbarOrder.get().slice(0, 2)).toEqual(['approval-mode', 'workspace-cwd'])
    expect(trigger.getAttribute('data-state')).toBe('closed')
    expect(screen.queryByRole('menuitem', { name: 'Home' })).toBeNull()

    // A press let go where it started is a click: the menu opens.
    press(trigger, 'pointerDown', 85)
    press(trigger, 'pointerUp', 85)

    expect(await screen.findByRole('menuitem', { name: 'Home' })).toBeTruthy()
    expect(trigger.getAttribute('data-state')).toBe('open')
  })

  it('keeps a press inside a chip’s open menu from lifting the chip behind it', async () => {
    layOutChipsInARow()
    renderBar(MENU_CHIPS)

    const trigger = menuTrigger('workspace-cwd')

    press(trigger, 'pointerDown', 25)
    press(trigger, 'pointerUp', 25)

    const option = await screen.findByRole('menuitem', { name: 'Other project' })

    expect(chip('workspace-cwd').contains(option)).toBe(false)

    press(option, 'pointerDown', 25)
    press(root.ownerDocument, 'pointerMove', 40)
    await settleMove()
    press(root.ownerDocument, 'pointerMove', 95)
    await settleMove()

    expect(chip('workspace-cwd').hasAttribute('data-dragging')).toBe(false)

    press(root.ownerDocument, 'pointerUp', 95)
    await settleMove()

    expect(chipOrder()).toEqual(['workspace-cwd', 'approval-mode', 'version-backend'])
    expect($statusbarOrder.get()).toEqual([])
  })

  it('keeps the browser from claiming a touch press on a chip, so a finger can drag it', async () => {
    const css = readFileSync(resolve(process.cwd(), 'src/app/redesign/portal-status-bar.css'), 'utf8')
    const chipRule = css.match(/\[data-slot='portal-status-bar-chip'\]\s*\{([^}]*)\}/)?.[1] ?? ''

    expect(chipRule).toMatch(/touch-action:\s*none;/)

    layOutChipsInARow()
    renderBar(MENU_CHIPS)

    const trigger = menuTrigger('workspace-cwd')

    const touch = (target: Element | Document, type: 'pointerDown' | 'pointerMove' | 'pointerUp', clientX: number) =>
      fireEvent[type](target, { button: 0, clientX, clientY: 10, isPrimary: true, pointerId: 7, pointerType: 'touch' })

    touch(trigger, 'pointerDown', 25)
    touch(root.ownerDocument, 'pointerMove', 40)
    await settleMove()
    touch(root.ownerDocument, 'pointerMove', 95)
    await settleMove()

    expect(chip('workspace-cwd').hasAttribute('data-dragging')).toBe(true)

    touch(root.ownerDocument, 'pointerUp', 95)
    await settleMove()

    expect(chipOrder()).toEqual(['approval-mode', 'workspace-cwd', 'version-backend'])
    expect(trigger.getAttribute('data-state')).toBe('closed')
  })

  it('lets only the pressing finger open or cancel a menu chip’s press', async () => {
    renderBar(MENU_CHIPS)

    const trigger = menuTrigger('workspace-cwd')
    const finger = (target: Element | Document, type: 'pointerDown' | 'pointerUp' | 'pointerCancel', pointerId: number) =>
      fireEvent[type](target, { button: 0, isPrimary: pointerId === 1, pointerId, pointerType: 'touch' })

    // A second finger lifting does not count as the first one's release.
    finger(trigger, 'pointerDown', 1)
    finger(root.ownerDocument, 'pointerUp', 2)
    expect(trigger.getAttribute('data-state')).toBe('closed')

    // Nor does a second finger's cancel drop the first one's press.
    finger(root.ownerDocument, 'pointerCancel', 2)
    finger(root.ownerDocument, 'pointerUp', 1)

    expect(await screen.findByRole('menuitem', { name: 'Home' })).toBeTruthy()
    expect(trigger.getAttribute('data-state')).toBe('open')
  })

  it('ignores a press from a pointer that is not the primary one', async () => {
    renderBar(MENU_CHIPS)

    const trigger = menuTrigger('workspace-cwd')

    fireEvent.pointerDown(trigger, { button: 0, isPrimary: false, pointerId: 2, pointerType: 'touch' })
    fireEvent.pointerUp(root.ownerDocument, { button: 0, isPrimary: false, pointerId: 2, pointerType: 'touch' })
    await settleMove()

    expect(trigger.getAttribute('data-state')).toBe('closed')
    expect(screen.queryByRole('menuitem', { name: 'Home' })).toBeNull()
  })

  it('drops a pending press when the chip goes away mid-press', () => {
    const onMenuOpenChange = vi.fn()

    renderBar([{ ...MENU_CHIPS[0], onMenuOpenChange }, ...MENU_CHIPS.slice(1)])

    const doc = root.ownerDocument

    press(menuTrigger('workspace-cwd'), 'pointerDown', 25)
    cleanup()
    press(doc, 'pointerUp', 25)

    expect(onMenuOpenChange).not.toHaveBeenCalled()
  })

  it('cancels a pointer drag on Escape without also closing the layer under it', async () => {
    layOutChipsInARow()
    renderBar([
      item('workspace-cwd', { toggleLabel: 'Workspace', variant: 'action' }),
      item('approval-mode', { toggleLabel: 'Approval mode', variant: 'action' }),
      item('version-backend', { lockedVisible: true, toggleLabel: 'Backend version' })
    ])

    // An overlay under the bar, following the lib/escape-layers.ts contract.
    const overlayClosed = vi.fn()

    const onOverlayEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && isTopEscapeLayer(ESCAPE_PRIORITY.overlay)) {
        overlayClosed()
      }
    }

    window.addEventListener('keydown', onOverlayEscape)

    try {
      press(menuTrigger('workspace-cwd'), 'pointerDown', 25)
      press(root.ownerDocument, 'pointerMove', 85)
      await settleMove()

      expect(chip('workspace-cwd').hasAttribute('data-dragging')).toBe(true)

      const escape = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' })

      root.dispatchEvent(escape)
      await settleMove()

      expect(chip('workspace-cwd').hasAttribute('data-dragging')).toBe(false)
      expect(escape.defaultPrevented).toBe(true)
      expect(overlayClosed).not.toHaveBeenCalled()
      // The move's layer is gone once the Escape is done, so the next Escape reaches the overlay.
      expect(isTopEscapeLayer(ESCAPE_PRIORITY.overlay)).toBe(true)

      press(root.ownerDocument, 'pointerUp', 85)
      fireEvent.keyDown(root, { code: 'Escape', key: 'Escape' })
      expect(overlayClosed).toHaveBeenCalledTimes(1)
      expect($statusbarOrder.get()).toEqual([])
    } finally {
      window.removeEventListener('keydown', onOverlayEscape)
    }
  })
})
