import type { LocalServer } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { type FormEvent, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Field, FieldHint } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { $localServers, $serverSetup, portHere, pressServer, saveServer } from './local-server'

/** Programs with a port of their own: their command is known, so it only has to be agreed to. */
const KNOWN: Record<string, { program: string; start: string; stop?: string }> = {
  '11434': { program: 'Ollama', start: 'ollama serve' },
  '1234': { program: 'LM Studio', start: 'lms server start', stop: 'lms server stop' }
}

/** A chosen file as a line for the shell; Windows opens a PowerShell script in an editor unless told to run it. */
export const lineFor = (file: string) =>
  /\.ps1$/i.test(file) ? `powershell -NoProfile -ExecutionPolicy Bypass -File "${file}"` : `"${file}"`

type Setup = NonNullable<ReturnType<typeof $serverSetup.get>>

function SetupForm({ known, setup }: { known?: LocalServer; setup: Setup }) {
  const usual = KNOWN[portHere(setup.url) ?? '']
  const [start, setStart] = useState(known?.start ?? usual?.start ?? '')
  const [stop, setStop] = useState(known ? known.stop : (usual?.stop ?? ''))
  const [state, setState] = useState<'saving' | null | { problem: string }>(null)
  const saving = state === 'saving'
  const close = () => $serverSetup.set(null)

  const save = async (line: string, run: boolean) => {
    setState('saving')

    try {
      await saveServer({ model: setup.model, name: setup.name, start: line.trim(), stop: stop.trim(), url: setup.url })
      close()
      const server = $localServers.get().find(one => one.name === setup.name)

      if (run && server && server.state !== 'ready') {
        void pressServer(server)
      }
    } catch (error) {
      setState({ problem: error instanceof Error ? error.message : String(error) })
    }
  }

  const choose = async () => {
    const [file] = await window.hermesDesktop.selectPaths({ multiple: false, title: 'The file that starts the model' })

    if (file) {
      setStart(lineFor(file))
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        void save(start, true)
      }}
    >
      <Field htmlFor="local-server-start" label="Start">
        <div className="flex gap-2">
          <Input
            autoComplete="off"
            className="font-mono"
            id="local-server-start"
            onChange={event => setStart(event.target.value)}
            placeholder="llama-server -m model.gguf --port 8080"
            spellCheck={false}
            value={start}
          />
          <Button onClick={() => void choose()} type="button" variant="outline">
            Choose file
          </Button>
        </div>
        <FieldHint>
          {!known && usual
            ? `This is the usual command for ${usual.program}. Change it if yours differs.`
            : 'The file you double-click to start it, or the command you type in a terminal.'}
        </FieldHint>
      </Field>
      <Field htmlFor="local-server-stop" label="Stop" optional optionalLabel="can stay empty">
        <Input
          autoComplete="off"
          className="font-mono"
          id="local-server-stop"
          onChange={event => setStop(event.target.value)}
          spellCheck={false}
          value={stop}
        />
        <FieldHint>Left empty, Hermes ends the program itself.</FieldHint>
      </Field>
      {state && state !== 'saving' && (
        <p className="text-xs text-destructive" role="alert">
          {state.problem}
        </p>
      )}
      <DialogFooter>
        {known && (
          <Button
            className="me-auto"
            disabled={saving}
            onClick={() => void save('', false)}
            type="button"
            variant="ghost"
          >
            Remove button
          </Button>
        )}
        <Button
          disabled={saving || !start.trim()}
          onClick={() => void save(start, false)}
          type="button"
          variant="outline"
        >
          Save
        </Button>
        <Button disabled={saving || !start.trim()} type="submit">
          Save and start
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Asks once how a model on this computer is started; from then on its row has a start and stop button. */
export function LocalServerSetupHost() {
  const setup = useStore($serverSetup)
  const servers = useStore($localServers)

  return (
    <Dialog onOpenChange={open => !open && $serverSetup.set(null)} open={setup !== null}>
      {setup && (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{`Start and stop ${setup.label}`}</DialogTitle>
            <DialogDescription>
              {`How is the model at ${setup.url} started? Its button appears in the model list.`}
            </DialogDescription>
          </DialogHeader>
          <SetupForm key={setup.name} known={servers.find(server => server.name === setup.name)} setup={setup} />
        </DialogContent>
      )}
    </Dialog>
  )
}
