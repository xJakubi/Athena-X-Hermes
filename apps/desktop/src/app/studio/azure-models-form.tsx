import './azure-models.css'

import { type FormEvent, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field, FieldHint } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  deleteCustomEndpoint,
  getCustomEndpoints,
  type ProfileScope,
  saveCustomEndpoint,
  validateCustomEndpoint
} from '@/hermes'
import { confirm } from '@/store/confirm'
import type { CustomEndpoint } from '@/types/hermes'

import { SettingsCard, SettingsGroup } from '../settings/settings-card'

import { findProblem, isAzureEndpoint, planAzure, splitNames } from './azure-models'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Settings, Models: the chat models deployed on the user's own Azure resource, all from one form. */
export function AzureModels({ onChanged, profile }: { onChanged: () => void; profile?: ProfileScope }) {
  const [saved, setSaved] = useState<CustomEndpoint[]>([])
  const [address, setAddress] = useState<null | string>(null)
  const [names, setNames] = useState('')
  const [key, setKey] = useState('')
  const [state, setState] = useState<{ message: string; ok: boolean } | 'saving' | null>(null)

  useEffect(() => {
    let stale = false

    const load = async () => {
      try {
        const { endpoints } = await getCustomEndpoints(profile)

        if (!stale) {
          setSaved(endpoints.filter(isAzureEndpoint))
        }
      } catch (error) {
        if (!stale) {
          setState({ message: messageOf(error), ok: false })
        }
      }
    }

    void load()

    return () => {
      stale = true
    }
  }, [profile])

  const models = saved.flatMap(endpoint => endpoint.models)
  const endpoint = address ?? saved.find(item => item.id !== 'azure-claude')?.base_url ?? saved[0]?.base_url ?? ''
  const deployments = splitNames(names)
  const saving = state === 'saving'

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setState('saving')

    try {
      const plan = planAzure(endpoint, deployments, key.trim(), saved)

      const problem = key.trim()
        ? await findProblem(plan, deployments, update => validateCustomEndpoint(update, profile))
        : null

      if (problem) {
        setState({ message: problem, ok: false })

        return
      }

      for (const update of plan) {
        setSaved((await saveCustomEndpoint(update, profile)).endpoints.filter(isAzureEndpoint))
      }

      setKey('')
      setNames('')
      setState({ message: 'Added. Pick them in the model menu.', ok: true })
      onChanged()
    } catch (error) {
      setState({ message: messageOf(error), ok: false })
    }
  }

  const remove = async () => {
    const sure = await confirm({
      confirmLabel: 'Remove',
      description: 'The key and the model names are deleted from this computer. Azure itself is not touched.',
      destructive: true,
      title: 'Remove your Azure models?'
    })

    if (!sure) {
      return
    }

    try {
      for (const { id } of saved) {
        setSaved((await deleteCustomEndpoint(id, profile)).endpoints.filter(isAzureEndpoint))
      }

      setAddress(null)
      setState(null)
      onChanged()
    } catch (error) {
      setState({ message: messageOf(error), ok: false })
    }
  }

  return (
    <SettingsGroup description="Chat models from your own Azure resource, on your own key." title="Azure Foundry">
      <SettingsCard>
        <form className="azure-models" onSubmit={event => void save(event)}>
          {models.length > 0 && (
            <div className="azure-models-saved">
              <ul aria-label="Added models">
                {models.map(model => (
                  <li key={model}>{model}</li>
                ))}
              </ul>
              <Button onClick={() => void remove()} size="sm" type="button" variant="ghost">
                Remove all
              </Button>
            </div>
          )}
          <Field htmlFor="azure-endpoint" label="Endpoint">
            <Input
              autoComplete="off"
              id="azure-endpoint"
              onChange={event => setAddress(event.target.value)}
              placeholder="https://your-resource.services.ai.azure.com"
              spellCheck={false}
              value={endpoint}
            />
          </Field>
          <Field htmlFor="azure-key" label="API key">
            <Input
              autoComplete="off"
              id="azure-key"
              onChange={event => setKey(event.target.value)}
              placeholder={models.length ? 'Saved. Type to replace it.' : 'Paste your key'}
              type="password"
              value={key}
            />
          </Field>
          <Field htmlFor="azure-names" label={models.length ? 'Add deployments' : 'Deployments'}>
            <Input
              autoComplete="off"
              id="azure-names"
              onChange={event => setNames(event.target.value)}
              placeholder="gpt-5.2, claude-opus-5, DeepSeek-V4"
              spellCheck={false}
              value={names}
            />
            <FieldHint>The names you gave them in Azure, separated with commas.</FieldHint>
          </Field>
          <div className="azure-models-end">
            <Button disabled={saving || !endpoint.trim() || !deployments.length} type="submit">
              {saving ? 'Checking the connection' : 'Add models'}
            </Button>
            {state && state !== 'saving' && (
              <p data-ok={state.ok ? '' : undefined} role="status">
                {state.message}
              </p>
            )}
          </div>
        </form>
      </SettingsCard>
    </SettingsGroup>
  )
}
