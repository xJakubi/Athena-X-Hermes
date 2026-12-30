import { JsonRpcGatewayError, type LocalServer } from '@hermes/shared'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSub,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { $gateway } from '@/store/gateway'
import { $notifications, clearNotifications } from '@/store/notifications'

import {
  $localServers,
  $serverSetup,
  freeName,
  portHere,
  serverOf,
  takeServers,
  useServersInList
} from './local-server'
import { LocalServerButton, LocalServerMark } from './local-server-button'
import { lineFor, LocalServerSetupHost } from './local-server-setup'

const muse = (changes: Partial<LocalServer> = {}): LocalServer => ({
  can_stop: true,
  error: '',
  models: ['muse-glimmer'],
  name: 'muse-local',
  percent: 0,
  start: 'serve.cmd',
  state: 'stopped',
  stop: '',
  url: 'http://127.0.0.1:8000/v1',
  ...changes
})

let now: LocalServer
let minute = 0
const calls: string[] = []

let known = true

const request = vi.fn(async (method: string, params?: unknown, _timeout?: number): Promise<unknown> => {
  if (method === 'local_servers.status') {
    return { servers: known ? [now] : [] }
  }

  if (method === 'local_servers.save') {
    now = muse(params as Partial<LocalServer>)
    known = Boolean(now.start)
    calls.push(method)

    return { servers: known ? [now] : [] }
  }

  calls.push(method)
  now = muse({ state: method.endsWith('start') ? 'starting' : 'stopping' })

  return now
})

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const picked = vi.fn()
const closed = vi.fn()

function List({ model = 'my-model', provider, url }: { model?: string; provider: string; url?: string }) {
  useServersInList()

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger onClick={picked}>
        Muse Glimmer
        <LocalServerButton label="My model" model={model} onSetUp={closed} provider={provider} url={url} />
      </DropdownMenuSubTrigger>
    </DropdownMenuSub>
  )
}

const openList = (provider = 'muse-local', url?: string) =>
  render(
    <DropdownMenu open>
      <DropdownMenuContent>
        <List provider={provider} url={url} />
      </DropdownMenuContent>
    </DropdownMenu>
  )

const button = () =>
  screen.queryByRole('button', { hidden: true, name: /Loading|Start|Stop|Running|start/ }) as HTMLButtonElement | null

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = vi.fn(() => false)
})

beforeEach(() => {
  vi.useFakeTimers()
  // Each test in its own time, or the click of one counts as the first half of a double click in the next.
  vi.setSystemTime(Date.UTC(2027, 0, 1, 0, (minute += 10)))
  // A window out of sight is not kept up to date, and jsdom calls its page hidden.
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  now = muse()
  known = true
  $serverSetup.set(null)
  calls.length = 0
  $localServers.set([])
  $gateway.set({ request } as never)
})

afterEach(() => {
  cleanup()
  clearNotifications()
  $gateway.set(null)
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('the start button of a local model', () => {
  it('starts, counts up to ready and stops, without picking the model', async () => {
    openList()
    await pass(10)
    expect(button()?.textContent).toBe('Start')

    fireEvent.click(button()!)
    await pass(10)
    expect(calls).toEqual(['local_servers.start'])
    expect(button()?.textContent).toBe('0%')

    now = muse({ percent: 62, state: 'starting' })
    await pass(800)
    expect(button()?.textContent).toBe('62%')

    now = muse({ percent: 100, state: 'ready' })
    await pass(800)
    expect(button()?.textContent).toBe('Stop')

    fireEvent.click(button()!)
    await pass(10)
    expect(calls).toEqual(['local_servers.start', 'local_servers.stop'])
    now = muse()
    await pass(800)
    expect(button()?.textContent).toBe('Start')
    expect(picked).not.toHaveBeenCalled()
  })

  it('a double click starts it once and does not call the start off', async () => {
    openList()
    await pass(10)
    fireEvent.click(button()!)
    await pass(200)
    fireEvent.click(button()!)
    await pass(200)
    expect(calls).toEqual(['local_servers.start'])
  })

  it('a reading made while the start is under way does not put the button back', async () => {
    openList()
    await pass(10)
    let answer = (_: LocalServer) => {}
    request.mockImplementationOnce(() => new Promise(resolve => (answer = resolve as typeof answer)))
    fireEvent.click(button()!)
    await pass(5_000)
    expect(button()?.dataset.state).toBe('starting')
    now = muse({ percent: 3, state: 'starting' })
    answer(now)
    await pass(800)
    expect(button()?.textContent).toBe('3%')
  })

  it('a refused start says why and leaves the button as it was', async () => {
    openList()
    await pass(10)
    request.mockRejectedValueOnce(new Error('The server is already starting in another window.'))
    fireEvent.click(button()!)
    await pass(10)
    expect(button()?.textContent).toBe('Start')
    expect(JSON.stringify($notifications.get())).toContain('already starting in another window')
  })

  it('is absent for every other model and on a Hermes that does not know it', async () => {
    openList('anthropic')
    await pass(10)
    expect(button()).toBeNull()
    cleanup()

    $localServers.set([muse()])
    request.mockRejectedValueOnce(new JsonRpcGatewayError('unknown method: local_servers.status', { code: -32601 }))
    openList()
    await pass(10)
    expect(button()).toBeNull()
  })
})

describe('a new model at the address of an old one', () => {
  const here = 'http://127.0.0.1:8000/v1'

  it('is not taken for the old one', async () => {
    openList('custom:new-model', here)
    await pass(10)
    expect(button()?.textContent).toBe('Set up')
    fireEvent.click(button()!)
    expect($serverSetup.get()).toMatchObject({ model: 'my-model', name: 'new-model' })
  })

  it('gets a name of its own when another agent uses that name for another port', () => {
    expect(freeName([muse()], 'muse-local', 'http://127.0.0.1:8001/v1')).toBe('muse-local-8001')
    expect(freeName([muse()], 'muse-local', here)).toBe('muse-local')
    expect(serverOf([muse()], 'muse-local', 'http://127.0.0.1:8001/v1', 'muse-glimmer')).toBeUndefined()
  })
})

describe('a model nobody gave a start command yet', () => {
  it('asks for it once, starts it and shows the button from then on', async () => {
    known = false
    openList('custom:my-model', 'http://localhost:8080/v1')
    render(<LocalServerSetupHost />)
    await pass(10)
    expect(button()?.textContent).toBe('Set up')

    fireEvent.click(button()!)
    await pass(10)
    expect(closed).toHaveBeenCalledOnce()
    expect(picked).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: ' C:\\AI\\go.cmd ' } })
    fireEvent.click(screen.getByText('Save and start'))
    await pass(10)
    expect(request).toHaveBeenCalledWith(
      'local_servers.save',
      { model: 'my-model', name: 'my-model', start: 'C:\\AI\\go.cmd', stop: '', url: 'http://localhost:8080/v1' },
      expect.any(Number)
    )
    expect(calls).toEqual(['local_servers.save', 'local_servers.start'])
    expect($serverSetup.get()).toBeNull()
  })

  it('keeps the window open with the reason when the command is refused', async () => {
    render(<LocalServerSetupHost />)
    act(() => $serverSetup.set({ label: 'My model', model: 'm', name: 'x', url: 'http://127.0.0.1:11434/v1' }))
    expect((screen.getByLabelText('Start') as HTMLInputElement).value).toBe('ollama serve')
    request.mockRejectedValueOnce(new Error('Hermes never runs this command'))
    fireEvent.click(screen.getByText('Save'))
    await pass(10)
    expect(screen.getByRole('alert').textContent).toContain('never runs this command')
  })

  it('can take the button away again', async () => {
    $localServers.set([muse()])
    render(<LocalServerSetupHost />)
    act(() => $serverSetup.set({ label: 'Muse', model: 'muse-glimmer', name: 'muse-local', url: muse().url }))
    expect((screen.getByLabelText('Start') as HTMLInputElement).value).toBe('serve.cmd')
    fireEvent.click(screen.getByText('Remove button'))
    await pass(10)
    expect($localServers.get()).toEqual([])
  })

  it('offers it only for models on this computer', () => {
    for (const url of [
      'http://127.0.0.1:8080/v1',
      'http://localhost:8080',
      'http://0.0.0.0:8080/v1',
      'http://[::1]:8080/v1'
    ]) {
      expect(portHere(url)).toBe('8080')
    }

    for (const url of [
      'https://api.openai.com/v1',
      'http://192.168.1.4:8080/v1',
      'https://localhost.example.com',
      '',
      null
    ]) {
      expect(portHere(url)).toBeUndefined()
    }
  })

  it('writes a chosen file as a line the shell runs', () => {
    expect(lineFor('C:\\My AI\\go.cmd')).toBe('"C:\\My AI\\go.cmd"')
    expect(lineFor('C:\\go.ps1')).toContain('powershell')
  })
})

describe('the readings', () => {
  it('knows the provider with and without the prefix of a custom one', () => {
    expect(serverOf([muse()], 'custom:muse-local')?.name).toBe('muse-local')
    expect(serverOf([muse()], 'muse')).toBeUndefined()
    expect(serverOf([muse()], '')).toBeUndefined()
    expect(serverOf([muse()], 'other-name', 'http://localhost:8000/v1', 'Muse-Glimmer')?.name).toBe('muse-local')
    expect(serverOf([muse()], 'other-name', 'https://example.com:8000/v1', 'muse-glimmer')).toBeUndefined()
  })

  it('tells the end of a start once: a failure with its reason, success when nothing on screen shows it', () => {
    takeServers([muse({ state: 'starting' })])
    takeServers([muse({ error: 'CUDA out of memory', state: 'failed' })])
    takeServers([muse({ error: 'CUDA out of memory', state: 'failed' })])
    expect($notifications.get()).toHaveLength(1)
    expect(JSON.stringify($notifications.get())).toContain('CUDA out of memory')
    takeServers([muse({ percent: 90, state: 'starting' })])
    takeServers([muse({ percent: 100, state: 'ready' })])
    expect(JSON.stringify($notifications.get())).toContain('The local model is ready')
  })

  it('the message box shows the number, then On, and asks nobody for other models', async () => {
    now = muse({ percent: 41, state: 'starting' })
    const box = render(<LocalServerMark provider="muse-local" />)
    await pass(10)
    expect(screen.getByTestId('local-server-mark').textContent).toBe('41%')
    now = muse({ percent: 100, state: 'ready' })
    await pass(800)
    expect(screen.getByTestId('local-server-mark').textContent).toBe('On')
    expect($notifications.get()).toHaveLength(0)
    box.unmount()

    render(<LocalServerMark provider="anthropic" />)
    await pass(10)
    request.mockClear()
    await pass(120_000)
    expect(request).not.toHaveBeenCalled()
  })
})
