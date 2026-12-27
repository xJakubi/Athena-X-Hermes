import type { ImageOptions } from '@hermes/shared'
import { describe, expect, it } from 'vitest'

import { buildImageRequest, type ImageDraft, sizeProblem } from './images-store'

// What the Azure provider declares (plugins/image_gen/azure-foundry).
const options: ImageOptions = {
  backgrounds: ['transparent', 'opaque', 'auto'],
  complexities: ['low', 'medium', 'high'],
  compression_formats: ['jpeg'],
  input_formats: ['png', 'jpeg', 'webp'],
  mask: true,
  max_images: 10,
  max_input_bytes: 50 * 1024 * 1024,
  max_input_images: 16,
  max_partial_images: 3,
  max_prompt_chars: 32_000,
  max_streamed_images: 1,
  moderations: ['auto', 'low'],
  output_formats: ['png', 'jpeg'],
  qualities: ['low', 'medium', 'high', 'xhigh', 'max', 'auto'],
  size_rules: { max_edge: 3840, max_pixels: 8_294_400, max_ratio: 3, min_pixels: 655_360, multiple_of: 16 },
  sizes: ['auto', '1536x1024', '1024x1024', '1024x1536'],
  transparent_formats: ['png']
}

const draft: ImageDraft = {
  background: 'auto',
  complexity: '',
  compression: 80,
  format: 'png',
  model: '',
  moderation: 'auto',
  n: 1,
  partials: 3,
  prompt: '  a chrome wing ',
  quality: 'auto',
  size: 'auto'
}

const reference = { id: 'r', name: 'a.png', source: 'C:/a.png' }

describe('image request', () => {
  it('sends only what was chosen', () => {
    expect(JSON.parse(JSON.stringify(buildImageRequest(draft, options, [], null)))).toEqual({
      images: [],
      mask: null,
      n: 1,
      output_format: 'png',
      partial_images: 3,
      prompt: 'a chrome wing'
    })
  })

  it('turns a transparent JPEG into a PNG, which the model can make', () => {
    const request = buildImageRequest({ ...draft, background: 'transparent', format: 'jpeg' }, options, [], null)

    expect(request).toMatchObject({ background: 'transparent', output_format: 'png' })
    expect(request.output_compression).toBeUndefined()
  })

  it('asks for previews only when one image is made', () => {
    expect(buildImageRequest({ ...draft, n: 4 }, options, [], null).partial_images).toBeUndefined()
  })

  it('compresses only a format that has compression', () => {
    expect(buildImageRequest({ ...draft, format: 'jpeg' }, options, [], null).output_compression).toBe(80)
    expect(buildImageRequest(draft, options, [], null).output_compression).toBeUndefined()
  })

  it('drops a mask that has no image under it', () => {
    expect(buildImageRequest(draft, options, [], 'data:mask').mask).toBeNull()
    expect(buildImageRequest(draft, options, [reference], 'data:mask').mask).toBe('data:mask')
  })
})

describe('image size', () => {
  it.each(['auto', '1024x1024', '3840x2160', '2160x3840', '1152x2048'])('allows %s', size => {
    expect(sizeProblem(size, options.size_rules)).toBeNull()
  })

  it.each([
    ['1000x1000', 'multiples of 16'],
    ['3856x1600', 'longest side'],
    ['3200x1024', 'times the short'],
    ['512x512', 'too small'],
    ['3840x3840', 'too large'],
    ['', 'width and a height']
  ])('explains why %s is refused', (size, reason) => {
    expect(sizeProblem(size, options.size_rules)).toContain(reason)
  })
})
