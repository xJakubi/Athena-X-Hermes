import type { ImageSettings } from '@hermes/shared'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { $gateway } from '@/store/gateway'

import { ImageConnection } from './image-connection'
import { $imageProvider, $imageSettings } from './images-store'

const SETTINGS: ImageSettings = {
  active: true,
  api_key_set: true,
  deployment: 'flare',
  deployments: ['flare'],
  endpoint: 'https://mine.openai.azure.com/openai/v1',
  everywhere: null,
  not_shared: [],
  provider: 'azure-foundry'
}

function open(settings: Partial<ImageSettings> = {}, saved: Partial<ImageSettings> = {}) {
  const request = vi.fn(async (method: string, _params?: object) => {
    switch (method) {
      case 'images.settings.set':
        return { ...SETTINGS, ...saved }

      case 'images.test':
        return { message: 'Connected to flare.', ok: true }

      case 'images.capabilities':
        return { providers: [] }

      default:
        return { next: null, records: [] }
    }
  })

  $gateway.set({ request } as never)
  $imageProvider.set({ provider: 'azure-foundry' } as never)
  $imageSettings.set({ ...SETTINGS, ...settings })
  render(<ImageConnection />)

  return () => request.mock.calls.find(([method]) => method === 'images.settings.set')?.[1]
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save and check' }))

afterEach(() => {
  cleanup()
  $gateway.set(null)
  $imageProvider.set(null)
  $imageSettings.set(null)
})

it('gives every agent the connection unless that was switched off', async () => {
  const sent = open()
  save()
  await waitFor(() => expect(sent()).toMatchObject({ activate: true, everywhere: true }))
})

it('keeps the switch off once it was', async () => {
  const sent = open({ everywhere: false })
  save()
  await waitFor(() => expect(sent()).toMatchObject({ activate: true, everywhere: false }))
})

it('names the agents that did not get it', async () => {
  open({}, { not_shared: ['solo'] })
  save()
  await screen.findByText('Connected to flare. These agents could not be given it: solo.')
})
