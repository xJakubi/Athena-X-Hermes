import './local-server.css'

import type { LocalServer } from '@hermes/shared'
import type { CSSProperties, SyntheticEvent } from 'react'

import {
  DropdownMenuItem,
  DropdownMenuLabel,
  dropdownMenuRow,
  dropdownMenuSectionLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'

import {
  $serverSetup,
  keyOf,
  nextStep,
  portHere,
  pressServer,
  serverWords,
  useLocalServer,
  useServerInBox
} from './local-server'

const HINTS: Record<LocalServer['state'], string> = {
  failed: 'It did not start. Try again',
  ready: 'Running. Stop it to free the graphics card',
  starting: 'Loading. Click to call it off',
  stopped: 'Start the model on this computer',
  stopping: 'Stopping'
}

const STATES: Record<LocalServer['state'], string> = {
  failed: 'Did not start',
  ready: 'Running',
  starting: 'Loading',
  stopped: 'Off',
  stopping: 'Stopping'
}

function Face({ server }: { server: LocalServer }) {
  const words = serverWords(server)

  return (
    <>
      {server.state === 'starting' ? (
        <span aria-hidden className="local-server-metal" data-text={words} />
      ) : (
        <span aria-hidden className="local-server-icon" />
      )}
      <span className="local-server-text">{words}</span>
    </>
  )
}

const face = (server: LocalServer) => ({
  className: 'local-server',
  'data-state': server.state,
  style: { '--ls-p': server.state === 'starting' ? server.percent / 100 : 0 } as CSSProperties
})

// The row around the button picks the model and closes the list; the button must do neither.
const keep = (event: SyntheticEvent) => event.stopPropagation()

interface LocalModel {
  /** What the window for the start command calls it. */
  label: string
  provider: string
  /** The model's address; only one on this computer can be started. */
  url?: null | string
}

const setUp = ({ label, provider, url }: LocalModel, server?: LocalServer) =>
  $serverSetup.set({ label, name: server?.name ?? keyOf(provider), url: server?.url ?? url ?? '' })

/** Start and stop in the row of a model that runs on this computer; "Set up" while nobody said how it starts. */
export function LocalServerButton({ onSetUp, ...model }: LocalModel & { onSetUp?: () => void }) {
  const server = useLocalServer(model.provider, model.url)

  if (!server && !portHere(model.url)) {
    return null
  }

  const hint = server ? server.error || HINTS[server.state] : 'Give this model a start and stop button'

  return (
    <Tip label={hint}>
      <button
        {...(server ? face(server) : { className: 'local-server', 'data-state': 'unknown' })}
        aria-label={server?.state === 'starting' ? `Loading, ${server.percent}%` : hint}
        onClick={event => {
          event.preventDefault()
          event.stopPropagation()

          if (server) {
            void pressServer(server)
          } else {
            setUp(model)
            onSetUp?.()
          }
        }}
        onKeyDown={keep}
        onPointerDown={keep}
        onPointerUp={keep}
        tabIndex={onSetUp ? -1 : undefined}
        type="button"
      >
        {server ? <Face server={server} /> : 'Set up'}
      </button>
    </Tip>
  )
}

/** The same switch as the first lines of the model's options, where the arrow keys reach it. */
export function LocalServerOption({ onSetUp, ...model }: LocalModel & { onSetUp: () => void }) {
  const server = useLocalServer(model.provider, model.url)

  if (!server && !portHere(model.url)) {
    return null
  }

  return (
    <>
      <DropdownMenuLabel className={dropdownMenuSectionLabel} data-model-picker-heading="true">
        On this computer
      </DropdownMenuLabel>
      {server && (
        <DropdownMenuItem
          className={dropdownMenuRow}
          disabled={!nextStep(server)}
          onSelect={event => {
            event.preventDefault()
            void pressServer(server)
          }}
        >
          {STATES[server.state]}
          <span {...face(server)} className="local-server ml-auto">
            <Face server={server} />
          </span>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        className={dropdownMenuRow}
        onSelect={() => {
          setUp(model, server)
          onSetUp()
        }}
      >
        {server ? 'Change start command' : 'Set up start and stop'}
      </DropdownMenuItem>
      <DropdownMenuSeparator className="mx-0" />
    </>
  )
}

/** Beside the model's name in the message box: how far it is, then whether it runs. */
export function LocalServerMark({ provider }: { provider: string }) {
  const server = useServerInBox(provider)

  if (!server) {
    return null
  }

  // Words, not a light: the dot beside a model's name already says that it was picked by hand.
  const words = server.state === 'starting' ? `${server.percent}%` : server.state === 'ready' ? 'On' : 'Off'

  return (
    <span className="local-server-mark" data-state={server.state} data-testid="local-server-mark">
      {words}
    </span>
  )
}
