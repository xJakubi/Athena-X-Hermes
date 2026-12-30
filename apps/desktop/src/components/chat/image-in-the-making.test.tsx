import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { $connection } from '@/store/session'

import { GeneratedImage } from './generated-image-result'

const DATA = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"/>'
const RESULT = { image: '/made/fox.png', success: true }
const glass = (view: { container: HTMLElement }) => view.container.querySelector('.frost')

async function load(view: { container: HTMLElement }) {
  await waitFor(() => expect(view.container.querySelector('img')).toBeTruthy())
  const image = view.container.querySelector('img')!
  Object.defineProperties(image, { naturalHeight: { value: 800 }, naturalWidth: { value: 800 } })
  act(() => void fireEvent.load(image))
}

beforeEach(() => {
  vi.stubGlobal('hermesDesktop', {
    api: vi.fn(async () => ({ dataUrl: DATA })),
    readFileDataUrl: vi.fn(async () => DATA)
  })
  $connection.set({ connectionId: 'glass', mode: 'local', profile: 'a' } as never)
})
afterEach(() => {
  cleanup()
  $connection.set(null)
  vi.unstubAllGlobals()
})

it('stands before a picture the chat waits for, and goes once it can be seen', async () => {
  const view = render(<GeneratedImage aspectRatio="landscape" />)
  expect(glass(view)).toBeTruthy()

  view.rerender(<GeneratedImage aspectRatio="landscape" result={RESULT} />)
  expect(glass(view)).toBeTruthy()

  await load(view)
  await waitFor(() => expect(glass(view)).toBeNull())
})

it('stays when the chat builds the message anew while it clears', async () => {
  const view = render(<GeneratedImage key="live" />)
  view.rerender(<GeneratedImage key="live" result={{ ...RESULT, image: '/made/anew.png' }} />)
  await waitFor(() => expect(view.container.querySelector('img')).toBeTruthy())

  view.rerender(<GeneratedImage key="stored" result={{ ...RESULT, image: '/made/anew.png' }} />)
  expect(glass(view)).toBeTruthy()

  await load(view)
  await waitFor(() => expect(glass(view)).toBeNull())

  // Once it is gone, the same picture is just a picture.
  view.rerender(<GeneratedImage key="later" result={{ ...RESULT, image: '/made/anew.png' }} />)
  expect(glass(view)).toBeNull()
})

it('is not there for a picture from the history', async () => {
  const view = render(<GeneratedImage result={{ ...RESULT, image: '/made/old.png' }} />)
  expect(glass(view)).toBeNull()

  await load(view)
  expect(glass(view)).toBeNull()
})

it('goes when making it failed', () => {
  const view = render(<GeneratedImage />)
  view.rerender(<GeneratedImage result={{ error: 'refused', success: false }} />)
  expect(glass(view)).toBeNull()
})

it('does not fade in again when the chat builds the message anew after the turn', async () => {
  const result = { ...RESULT, image: '/made/settled.png' }
  const view = render(<GeneratedImage key="live" />)
  view.rerender(<GeneratedImage key="live" result={result} />)
  await load(view)
  await waitFor(() => expect(glass(view)).toBeNull())

  view.rerender(<GeneratedImage key="settled" result={result} />)
  const image = view.container.querySelector('img')!
  expect(image.className).toContain('opacity-100')
  expect(image.className).not.toContain('transition-opacity')
})
