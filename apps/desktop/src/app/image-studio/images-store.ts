import type {
  ImageOptions,
  ImageProviderCapabilities,
  ImageRecord,
  ImagesCapabilitiesResult,
  ImagesCreateParams,
  ImageSettings,
  ImageSizeRules,
  ImagesListResult,
  ImagesPartialPayload,
  ImagesSettingsSetParams,
  ImagesTestResult
} from '@hermes/shared'
import { randomUuid } from '@hermes/shared'
import { atom } from 'nanostores'

import { onGatewayEvent } from '@/contrib/events'
import { persistentAtom } from '@/lib/persisted'
import { $gateway } from '@/store/gateway'
import { $activeGatewayProfile } from '@/store/profile'

/** What the page is set to make next. `auto` and '' leave the choice to the model. */
export interface ImageDraft {
  background: string
  complexity: string
  compression: number
  format: string
  model: string
  moderation: string
  n: number
  partials: number
  prompt: string
  quality: string
  size: string
}

/** An image the next request edits or takes from: a data URL, or a path on the gateway's machine. */
export interface ImageReference {
  id: string
  name: string
  source: string
}

export interface ImageJob {
  id: string
  /** The newest preview, and how many have come. */
  preview: { count: number; src: string } | null
  startedAt: number
}

const DEFAULT_DRAFT: ImageDraft = {
  background: 'auto',
  complexity: '',
  compression: 90,
  format: 'png',
  model: '',
  moderation: 'auto',
  n: 1,
  partials: 3,
  prompt: '',
  quality: 'auto',
  size: 'auto'
}

export const $imageDraft = persistentAtom<ImageDraft>('hermes.desktop.images.draft.v1', DEFAULT_DRAFT, {
  decode: raw => {
    try {
      return { ...DEFAULT_DRAFT, ...(JSON.parse(raw) as Partial<ImageDraft>) }
    } catch {
      return DEFAULT_DRAFT
    }
  },
  encode: value => JSON.stringify(value)
})

export const $imageProvider = atom<ImageProviderCapabilities | null>(null)
export const $imageSettings = atom<ImageSettings | null>(null)
export const $imageRecords = atom<readonly ImageRecord[]>([])
export const $imageNextPage = atom<null | string>(null)
export const $imageReferences = atom<readonly ImageReference[]>([])
/** PNG data URL over the first reference: transparent where the model may paint. */
export const $imageMask = atom<null | string>(null)
export const $imageJob = atom<ImageJob | null>(null)
export const $imageError = atom<null | string>(null)
/** The record on the stage; null follows the newest. */
export const $shownImage = atom<null | string>(null)
export const $imagesLoaded = atom(false)

/** A 4K render at the highest quality takes minutes; the server ends it, not this client. */
const CREATE_TIMEOUT_MS = 20 * 60_000
const PAGE = 48

function call<T>(method: string, params: object = {}, timeoutMs?: number): Promise<T> {
  const gateway = $gateway.get()

  if (!gateway) {
    return Promise.reject(new Error('Hermes is not connected.'))
  }

  return gateway.request<T>(method, { profile: $activeGatewayProfile.get(), ...params }, timeoutMs)
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const updateDraft = (changes: Partial<ImageDraft>) => $imageDraft.set({ ...$imageDraft.get(), ...changes })

export async function loadImages(): Promise<void> {
  try {
    const [capabilities, page] = await Promise.all([
      call<ImagesCapabilitiesResult>('images.capabilities'),
      call<ImagesListResult>('images.list', { limit: PAGE })
    ])
    const { providers } = capabilities
    const provider =
      providers.find(item => item.active) ?? providers.find(item => item.configured) ?? providers[0] ?? null

    $imageProvider.set(provider)
    $imageRecords.set(page.records)
    $imageNextPage.set(page.next)
    $imageSettings.set(provider && (await call<ImageSettings>('images.settings.get', { provider: provider.provider })))
    $imageError.set(null)
  } catch (error) {
    $imageError.set(messageOf(error))
  } finally {
    $imagesLoaded.set(true)
  }
}

export async function loadMoreImages(): Promise<void> {
  const before = $imageNextPage.get()

  if (!before) {
    return
  }

  $imageNextPage.set(null)

  const page = await call<ImagesListResult>('images.list', { before, limit: PAGE })

  $imageRecords.set([...$imageRecords.get(), ...page.records])
  $imageNextPage.set(page.next)
}

/** Save the connection, then prove it works. The key goes one way: only whether one is set comes back. */
export async function saveImageConnection(
  changes: Omit<ImagesSettingsSetParams, 'profile' | 'provider'>
): Promise<ImagesTestResult> {
  const provider = $imageProvider.get()?.provider

  if (!provider) {
    throw new Error('No image provider is installed.')
  }

  const saved = await call<ImageSettings>('images.settings.set', { provider, ...changes }, 60_000)
  const result = await call<ImagesTestResult>('images.test', { provider }, 60_000)

  await loadImages()

  return result.ok && saved.not_shared?.length
    ? {
        ...result,
        message: `${result.message} These agents could not be given it: ${saved.not_shared.join(', ')}.`,
        ok: false
      }
    : result
}

export const parseSize = (size: string): [number, number] | null => {
  const match = /^(\d+)x(\d+)$/.exec(size)

  return match ? [Number(match[1]), Number(match[2])] : null
}

/** Why the model would refuse this size, or null. */
export function sizeProblem(size: string, rules: ImageSizeRules): null | string {
  const parsed = parseSize(size)

  if (!parsed) {
    return size === 'auto' ? null : 'Enter a width and a height.'
  }

  const [width, height] = parsed
  const pixels = width * height

  if (width % rules.multiple_of || height % rules.multiple_of) {
    return `Width and height must be multiples of ${rules.multiple_of}.`
  }

  if (Math.max(width, height) > rules.max_edge) {
    return `The longest side can be ${rules.max_edge} pixels.`
  }

  if (Math.max(width, height) > rules.max_ratio * Math.min(width, height)) {
    return `The long side can be ${rules.max_ratio} times the short one.`
  }

  if (pixels < rules.min_pixels) {
    return 'That is too small. Try 1024 × 1024.'
  }

  return pixels > rules.max_pixels ? 'That is too large. 3840 × 2160 is the most.' : null
}

/** The request for a draft: only what was chosen, and nothing the model refuses together. */
export function buildImageRequest(
  draft: ImageDraft,
  options: ImageOptions,
  references: readonly ImageReference[],
  mask: null | string
): Omit<ImagesCreateParams, 'provider' | 'request_id'> {
  const chosen = (value: string) => (value && value !== 'auto' ? value : undefined)
  const transparent = draft.background === 'transparent'
  const format =
    transparent && !options.transparent_formats.includes(draft.format)
      ? options.transparent_formats[0]
      : draft.format || undefined

  return {
    background: chosen(draft.background),
    complexity: chosen(draft.complexity),
    images: references.map(reference => reference.source),
    mask: references.length ? mask : null,
    model: draft.model || undefined,
    moderation: chosen(draft.moderation),
    n: draft.n,
    output_compression: format && options.compression_formats.includes(format) ? draft.compression : undefined,
    output_format: format,
    partial_images: draft.n <= options.max_streamed_images && draft.partials > 0 ? draft.partials : undefined,
    prompt: draft.prompt.trim(),
    quality: chosen(draft.quality),
    size: chosen(draft.size)
  }
}

export async function createImages(): Promise<void> {
  const provider = $imageProvider.get()

  if (!provider || $imageJob.get()) {
    return
  }

  const id = randomUuid()
  const request = buildImageRequest($imageDraft.get(), provider.options, $imageReferences.get(), $imageMask.get())

  $imageError.set(null)
  $imageJob.set({ id, preview: null, startedAt: Date.now() })

  const stop = onGatewayEvent('images.partial', event => {
    const payload = event.payload as ImagesPartialPayload
    const job = $imageJob.get()

    if (job && payload.request_id === job.id) {
      $imageJob.set({ ...job, preview: { count: (job.preview?.count ?? 0) + 1, src: payload.image_data } })
    }
  })

  try {
    const record = await call<ImageRecord>(
      'images.create',
      { provider: provider.provider, request_id: id, ...request },
      CREATE_TIMEOUT_MS
    )

    $imageRecords.set([record, ...$imageRecords.get()])
    $shownImage.set(record.id)
  } catch (error) {
    const cancelled = (error as { data?: { error_type?: string } }).data?.error_type === 'cancelled'

    $imageError.set(cancelled ? null : messageOf(error))
  } finally {
    stop()
    $imageJob.set(null)
  }
}

export function cancelImages(): void {
  const job = $imageJob.get()

  if (job) {
    void call('images.cancel', { request_id: job.id }).catch(error => $imageError.set(messageOf(error)))
  }
}

export function addReferences(added: readonly Omit<ImageReference, 'id'>[]): void {
  const limit = $imageProvider.get()?.options.max_input_images ?? 1
  const all = [...$imageReferences.get(), ...added.map(item => ({ ...item, id: randomUuid() }))]

  $imageReferences.set(all.slice(0, limit))

  if (all.length > limit) {
    $imageError.set(`The model takes ${limit} images at most. The rest were left out.`)
  }
}

export function removeReference(id: string): void {
  const [first] = $imageReferences.get()

  // The mask is drawn over the first image and means nothing over another.
  if (first?.id === id) {
    $imageMask.set(null)
  }

  $imageReferences.set($imageReferences.get().filter(item => item.id !== id))
}

/** Start an edit from a finished image. */
export function editFrom(path: string, mask: null | string = null): void {
  $imageReferences.set([{ id: randomUuid(), name: path.split(/[\\/]/).at(-1) ?? path, source: path }])
  $imageMask.set(mask)
}

/** Put a record's prompt and settings back in the form. */
export function reuseRecord(record: ImageRecord): void {
  const { settings } = record

  updateDraft({
    background: settings.background ?? 'auto',
    complexity: settings.complexity ?? '',
    compression: settings.output_compression ?? DEFAULT_DRAFT.compression,
    format: settings.output_format ?? DEFAULT_DRAFT.format,
    model: $imageProvider.get()?.models.includes(record.model) ? record.model : '',
    moderation: settings.moderation ?? 'auto',
    n: settings.n ?? 1,
    prompt: record.prompt,
    quality: settings.quality ?? 'auto',
    size: settings.size ?? 'auto'
  })
}
