import { useStore } from '@nanostores/react'
import { type FormEvent, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field, FieldHint } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

import { $imageSettings, saveImageConnection } from './images-store'

/** Where the images come from: the user's own Azure endpoint, deployment and key. */
export function ImageConnection({ onSaved }: { onSaved?: () => void }) {
  const settings = useStore($imageSettings)
  const [endpoint, setEndpoint] = useState(settings?.endpoint ?? '')
  const [deployments, setDeployments] = useState(settings?.deployments.join(', ') ?? '')
  const [key, setKey] = useState('')
  const [agent, setAgent] = useState(settings?.active ?? true)
  const [everywhere, setEverywhere] = useState(settings?.everywhere ?? true)
  const [state, setState] = useState<{ message: string; ok: boolean } | 'saving' | null>(null)

  const names = deployments
    .split(/[\s,]+/)
    .map(name => name.trim())
    .filter(Boolean)
  const ready = Boolean(endpoint.trim() && names.length && (key.trim() || settings?.api_key_set))

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setState('saving')

    try {
      const result = await saveImageConnection({
        activate: agent,
        everywhere: agent && everywhere,
        deployment: names[0],
        deployments: names,
        endpoint: endpoint.trim(),
        ...(key.trim() ? { api_key: key.trim() } : {})
      })

      setKey('')
      setState(result)

      if (result.ok) {
        onSaved?.()
      }
    } catch (error) {
      setState({ message: error instanceof Error ? error.message : String(error), ok: false })
    }
  }

  return (
    <form className="image-connection" onSubmit={event => void save(event)}>
      <Field htmlFor="image-endpoint" label="Endpoint">
        <Input
          autoComplete="off"
          id="image-endpoint"
          onChange={event => setEndpoint(event.target.value)}
          placeholder="https://your-resource.services.ai.azure.com/openai/v1"
          value={endpoint}
        />
      </Field>
      <Field htmlFor="image-deployment" label="Deployment">
        <Input
          autoComplete="off"
          id="image-deployment"
          onChange={event => setDeployments(event.target.value)}
          placeholder="gpt-image-2.6-flare"
          value={deployments}
        />
        <FieldHint>Separate several with commas. The first is used by default.</FieldHint>
      </Field>
      <Field htmlFor="image-key" label="API key">
        <Input
          autoComplete="off"
          id="image-key"
          onChange={event => setKey(event.target.value)}
          placeholder={settings?.api_key_set ? 'Saved. Type to replace it.' : 'Paste your key'}
          type="password"
          value={key}
        />
      </Field>
      <label className="image-connection-agent">
        <Switch checked={agent} onCheckedChange={setAgent} />
        Hermes uses this when I ask for an image in a chat
      </label>
      {agent && (
        <label className="image-connection-agent">
          <Switch checked={everywhere} onCheckedChange={setEverywhere} />
          Every agent uses it, new ones too
        </label>
      )}
      <div className="image-connection-end">
        <Button disabled={!ready || state === 'saving'} type="submit">
          {state === 'saving' ? 'Checking the connection' : 'Save and check'}
        </Button>
        {state && state !== 'saving' && (
          <p data-ok={state.ok ? '' : undefined} role="status">
            {state.message}
          </p>
        )}
      </div>
    </form>
  )
}
