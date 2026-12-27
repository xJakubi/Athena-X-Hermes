import type { ImageRecord } from '@hermes/shared'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { ImageStage } from './image-stage'
import { $imageError, $imageJob, $imageRecords } from './images-store'

const RECORD: ImageRecord = {
  created_at: 1,
  id: 'new',
  images: [{ mime: 'image/png', path: 'data:image/png;base64,AAAA' }],
  input_images: 0,
  masked: false,
  modality: 'text',
  model: 'gpt-image',
  prompt: 'A chrome wing',
  provider: 'azure',
  settings: {}
}

const glass = (view: { container: HTMLElement }) => view.container.querySelector('.frost')
const stage = (record: ImageRecord | null) => <ImageStage onMask={vi.fn()} record={record} />

afterEach(() => {
  cleanup()
  $imageJob.set(null)
  $imageError.set(null)
  $imageRecords.set([])
})

it('puts up the glass while an image is made, counts real previews and nothing else', () => {
  $imageJob.set({ id: 'a', preview: null, startedAt: Date.now() })
  const view = render(stage(null))

  expect(glass(view)).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe('Making your image')

  act(() => $imageJob.set({ ...$imageJob.get()!, preview: { count: 1, src: 'data:image/png;base64,AAAA' } }))

  expect(screen.getByRole('status').textContent).toBe('Preview 1')
  expect(view.container.querySelector<HTMLElement>('.image-making')?.dataset.previews).toBe('1')
})

it('takes the glass down after a failure and says what went wrong', async () => {
  $imageJob.set({ id: 'a', preview: null, startedAt: Date.now() })
  const view = render(stage(null))

  act(() => {
    $imageError.set('The service refused this prompt.')
    $imageJob.set(null)
  })

  expect(screen.getByRole('alert').textContent).toContain('The service refused this prompt.')
  await waitFor(() => expect(glass(view)).toBeNull())
  expect(screen.getByText('Describe an image below and it appears here.')).toBeTruthy()
})

it('keeps the glass until the finished picture can be seen, and does not develop it a second time', async () => {
  $imageJob.set({ id: 'a', preview: null, startedAt: Date.now() })
  const view = render(stage(null))

  act(() => {
    $imageRecords.set([RECORD])
    $imageJob.set(null)
  })
  view.rerender(stage(RECORD))

  const picture = await screen.findByAltText<HTMLImageElement>('A chrome wing')
  expect(glass(view)).toBeTruthy()

  picture.decode = () => Promise.resolve()
  act(() => void picture.dispatchEvent(new Event('load')))

  await waitFor(() => expect(glass(view)).toBeNull())
  expect(view.container.querySelector<HTMLElement>('.image-results')?.dataset.revealed).toBe('')
})
