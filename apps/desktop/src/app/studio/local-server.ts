import type { LocalServer, LocalServersResult } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import { isMissingRpcMethod } from '@/lib/gateway-rpc'
import { $gateway } from '@/store/gateway'
import { notify, notifyError } from '@/store/notifications'

/** The model servers on this computer that Hermes can start and stop (`local_servers` in config.yaml). */
export const $localServers = atom<LocalServer[]>([])

const MOVING = 700
const LOOKED_AT = 2_500
const RESTING = 15_000
/** A second click this soon was meant for the first one: it must not call off the start. */
const TWICE = 900

/** The model whose start command is being asked for; the window for it is open while this is set. */
export const $serverSetup = atom<{ label: string; model: string; name: string; url: string } | null>(null)

/** A provider's key in the config; the catalog may name it `custom:<key>`. */
export const keyOf = (provider: string) => provider.replace(/^custom:/, '')

/** The port of an address on this computer; nothing for a model that runs anywhere else. */
export function portHere(url: null | string | undefined): string | undefined {
  try {
    const { hostname, port, protocol } = new URL(url ?? '')

    return /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\])$/i.test(hostname)
      ? port || (protocol === 'https:' ? '443' : '80')
      : undefined
  } catch {
    return undefined
  }
}

const plain = (model: string) =>
  model
    .trim()
    .toLowerCase()
    .replace(/:latest$/, '')

/** The server behind a provider's row. Two agents may call one server by different names, and two servers may use one
 *  port in turn: there the port and the model together tell. */
export function serverOf(
  servers: readonly LocalServer[],
  provider: string,
  url?: null | string,
  model?: null | string
): LocalServer | undefined {
  const key = keyOf(provider)
  const port = portHere(url)

  return (
    servers.find(server => key && server.name === key && (!port || portHere(server.url) === port)) ??
    servers.find(server => port && portHere(server.url) === port && model && server.models.includes(plain(model)))
  )
}

/** A name for a new server: the provider's key, unless another agent's provider of that name has a different port. */
export function freeName(servers: readonly LocalServer[], provider: string, url?: null | string): string {
  const key = keyOf(provider)
  const port = portHere(url)
  const taken = servers.some(server => server.name === key && portHere(server.url) !== port)

  return taken && port ? `${key}-${port}` : key
}

export const isMoving = (server: LocalServer) => server.state === 'starting' || server.state === 'stopping'

/** What stands on the button. */
export function serverWords(server: LocalServer): string {
  switch (server.state) {
    case 'starting':
      return `${server.percent}%`

    case 'ready':
      return 'Stop'

    case 'stopping':
      return 'Stopping'

    case 'failed':
      return 'Retry'

    default:
      return 'Start'
  }
}

/** What a click does right now; nothing while it stops. */
export function nextStep(server: LocalServer): 'start' | 'stop' | null {
  if (server.state === 'stopping') {
    return null
  }

  if (server.state === 'ready' || server.state === 'starting') {
    return server.can_stop ? 'stop' : null
  }

  return 'start'
}

/** Takes a reading. Loading can take minutes, so its end is told wherever the user is by then: a failure always,
 *  success unless the list or a message box shows it already. */
export function takeServers(next: LocalServer[]): void {
  for (const server of next) {
    const before = $localServers.get().find(known => known.name === server.name)

    if (server.state === 'failed' && before?.state === 'starting') {
      notify({
        id: `local-server-${server.name}`,
        kind: 'error',
        message: server.error,
        title: 'The local model did not start'
      })
    } else if (server.state === 'ready' && before?.state === 'starting' && !shown(server)) {
      notify({
        id: `local-server-${server.name}`,
        kind: 'success',
        message: 'Pick it in the model list to use it.',
        title: 'The local model is ready'
      })
    }
  }

  if (JSON.stringify(next) !== JSON.stringify($localServers.get())) {
    $localServers.set(next)
  }
}

const shown = (server: LocalServer) => lists > 0 || [...boxes].some(box => serverOf([server], box.provider))

const put = (server: LocalServer) =>
  takeServers($localServers.get().map(known => (known.name === server.name ? server : known)))

/** The open lists, and the providers message boxes show. */
let lists = 0
const boxes = new Set<{ provider: string }>()
let timer: ReturnType<typeof setTimeout> | undefined
let asking = false
let clicks = 0
let pressing = false
let lastClick = 0

/** How long until the next look; nothing when nobody needs one. */
function pause(): number | undefined {
  const servers = $localServers.get()

  if (servers.some(isMoving)) {
    return MOVING
  }

  if (lists) {
    return LOOKED_AT
  }

  return [...boxes].some(box => serverOf(servers, box.provider)) ? RESTING : undefined
}

function plan(after = pause()) {
  clearTimeout(timer)
  timer = after === undefined || !(lists || boxes.size) ? undefined : setTimeout(() => void read(), after)
}

async function read() {
  const gateway = $gateway.get()

  if (asking) {
    return
  }

  if (gateway && !document.hidden) {
    asking = true
    const asked = clicks

    try {
      const { servers } = await gateway.request<LocalServersResult>('local_servers.status', {}, 10_000)

      // An answer from around a click knows nothing of it yet.
      if (!pressing && asked === clicks) {
        takeServers(servers)
      }
    } catch (error) {
      // The Hermes on another machine may be older; a dropped connection keeps what was known.
      if (isMissingRpcMethod(error)) {
        $localServers.set([])
      }
    } finally {
      asking = false
    }
  }

  plan()
}

/** The button: starts what is off, stops what runs, calls off a start. */
export async function pressServer(server: LocalServer): Promise<void> {
  const step = nextStep(server)
  const now = Date.now()

  if (!step || pressing || Math.abs(now - lastClick) < TWICE) {
    return
  }

  lastClick = now
  clicks += 1
  pressing = true
  put({ ...server, error: '', percent: 0, state: step === 'start' ? 'starting' : 'stopping' })

  try {
    const gateway = $gateway.get()

    if (!gateway) {
      throw new Error('Hermes is not connected.')
    }

    put(await gateway.request<LocalServer>(`local_servers.${step}`, { name: server.name }, 60_000))
  } catch (error) {
    put(server)
    notifyError(error, step === 'start' ? 'Could not start the local model' : 'Could not stop the local model', {
      id: `local-server-${server.name}`
    })
  } finally {
    pressing = false
    plan()
  }
}

/** Keeps the readings fresh while a model list is open. */
export function useServersInList(): void {
  const gateway = useStore($gateway)

  useEffect(() => {
    lists += 1
    plan(0)

    return () => {
      lists -= 1
      plan()
    }
  }, [gateway])
}

/** The server of the model a message box shows, followed while the box is there. */
export function useServerInBox(provider: string): LocalServer | undefined {
  const gateway = useStore($gateway)

  useEffect(() => {
    const box = { provider }
    boxes.add(box)
    plan(0)

    return () => {
      boxes.delete(box)
      plan()
    }
  }, [gateway, provider])

  return useLocalServer(provider)
}

export function useLocalServer(provider: string, url?: null | string, model?: null | string): LocalServer | undefined {
  return serverOf(useStore($localServers), provider, url, model)
}

/** Keeps how a server is started; without a start command it is forgotten. Throws with words that can be shown. */
export async function saveServer(server: {
  model: string
  name: string
  start: string
  stop: string
  url: string
}): Promise<void> {
  const gateway = $gateway.get()

  if (!gateway) {
    throw new Error('Hermes is not connected.')
  }

  const { servers } = await gateway.request<LocalServersResult>('local_servers.save', server, 20_000)
  clicks += 1
  takeServers(servers)
  plan()
}
