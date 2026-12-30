import type { LocalServer } from '@hermes/shared'
import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { atom } from 'nanostores'

import { ejectLocalModel, loadLocalModel } from '@/hermes'
import { type LocalModelsOwner, localModelsRequestScope, refreshLocalModels } from '@/store/local-runtime-jobs'
import { notifyError } from '@/store/notifications'
import type { LocalModelsStatus } from '@/types/hermes'

/** What Hermes' own engine says, and which engine that is. */
export interface OwnEngine {
  owner: LocalModelsOwner
  status?: LocalModelsStatus
}

type Press = { at: number; state: 'starting' | 'stopping' }

/** Clicks the engine has not answered with a new state yet, by model. */
export const $ownPresses = atom<Readonly<Record<string, Press>>>({})

/** A click is forgotten soon after its request ended; this only catches one that never does. */
const PATIENCE = 300_000
/** The next reading of the engine is on its way when its answer is there; so long the click still stands for it. */
const NEXT_READING = 2_500
/** A second click this soon was meant for the first one. */
const TWICE = 900

/** Models being asked for, and those of them that were called off meanwhile. */
const loads = new Set<string>()
const calledOff = new Set<string>()

const put = (model: string, press?: Press) => {
  const { [model]: _, ...others } = $ownPresses.get()
  $ownPresses.set(press ? { ...others, [model]: press } : others)
}

/** One of the models Hermes runs itself, in the words of the start and stop button. */
export function ownModel(
  status: LocalModelsStatus | undefined,
  model: string,
  press?: Press,
  now = Date.now()
): LocalServer | undefined {
  // The Hermes on another machine may be older and say less.
  if (!status?.models?.some(one => one.id === model)) {
    return undefined
  }

  const loading = status.loading?.[model]
  const memory = status.loaded_models?.[model]
  const clicked = press && now - press.at < PATIENCE ? press.state : undefined

  const state =
    clicked === 'stopping' && (loading || memory)
      ? 'stopping'
      : loading || memory === 'loading'
        ? 'starting'
        : memory
          ? 'ready'
          : clicked === 'starting'
            ? 'starting'
            : 'stopped'

  return {
    can_stop: true,
    error: '',
    models: [model],
    name: model,
    percent: state === 'ready' ? 100 : state === 'starting' ? Math.min(loading?.percent ?? 0, 99) : 0,
    start: '',
    state,
    stop: '',
    url: status.server_base_url ?? ''
  }
}

/** Loads the model into memory, takes it out again, or calls the loading off. */
export async function pressOwnModel(model: LocalServer, owner: LocalModelsOwner, client: QueryClient): Promise<void> {
  const { name, state } = model
  const now = Date.now()
  const before = $ownPresses.get()[name]

  if (state === 'stopping' || (before && now - before.at < TWICE)) {
    return
  }

  const starts = state === 'stopped'
  const press: Press = { at: now, state: starts ? 'starting' : 'stopping' }
  put(name, press)

  if (loads.has(name)) {
    // The engine has not taken the order yet, so there is nothing to stop: it is stopped as soon as there is.
    calledOff[starts ? 'delete' : 'add'](name)

    return
  }

  const scope = localModelsRequestScope(owner)

  try {
    if (starts) {
      loads.add(name)

      try {
        await loadLocalModel(name, scope)
      } finally {
        loads.delete(name)
      }

      if (calledOff.delete(name)) {
        await ejectLocalModel(name, scope)
      }
    } else {
      await ejectLocalModel(name, scope)
    }

    refreshLocalModels(owner, client)
    const last = $ownPresses.get()[name]
    setTimeout(() => $ownPresses.get()[name] === last && put(name), NEXT_READING)
  } catch (error) {
    calledOff.delete(name)
    put(name)
    notifyError(error, starts ? 'Could not start the local model' : 'Could not stop the local model', {
      id: `own-model-${name}`
    })
  }
}

export function usePressOwnModel(owner: LocalModelsOwner): (model: LocalServer) => void {
  const client = useQueryClient()

  return model => void pressOwnModel(model, owner, client)
}
