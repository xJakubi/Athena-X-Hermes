import type { ImageOptions } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { type ReactNode, useState } from 'react'

import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'

import { $imageDraft, $imageProvider, parseSize, sizeProblem, updateDraft } from './images-store'

/** Common shapes the rules allow beyond the model's own list. */
const EXTRA_SIZES = ['2048x1152', '1152x2048', '3840x2160', '2160x3840']

const NAMES: Record<string, string> = {
  '': 'Auto',
  auto: 'Auto',
  high: 'High',
  jpeg: 'JPEG',
  low: 'Low',
  max: 'Max',
  medium: 'Medium',
  opaque: 'Solid',
  png: 'PNG',
  transparent: 'None',
  xhigh: 'Extra high'
}

const nameOf = (value: string) => NAMES[value] ?? value

function ratioOf(size: string): string {
  const [width, height] = parseSize(size) ?? [1, 1]
  const divide = (a: number, b: number): number => (b ? divide(b, a % b) : a)
  const by = divide(width, height)

  return `${width / by}:${height / by}`
}

function Row({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="image-option">
      <span>{label}</span>
      {children}
    </div>
  )
}

/** Three or fewer choices sit side by side; more open as a list. */
function Choice({
  label,
  onChange,
  value,
  values
}: {
  label: string
  onChange: (value: string) => void
  value: string
  values: readonly string[]
}) {
  return (
    <Row label={label}>
      {values.length <= 3 ? (
        <SegmentedControl onChange={onChange} options={values.map(id => ({ id, label: nameOf(id) }))} value={value} />
      ) : (
        <Select onValueChange={onChange} value={value}>
          <SelectTrigger aria-label={label} size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {values.map(item => (
              <SelectItem key={item} value={item}>
                {nameOf(item)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Row>
  )
}

function SizePicker({ options }: { options: ImageOptions }) {
  const { size } = useStore($imageDraft)
  const sizes = [...options.sizes, ...EXTRA_SIZES.filter(item => !sizeProblem(item, options.size_rules))]
  const [custom, setCustom] = useState(() => !sizes.includes(size))
  const [width, height] = (size === 'auto' ? '' : size).split('x')
  const problem = custom ? sizeProblem(size, options.size_rules) : null

  return (
    <div className="image-sizes">
      <div role="radiogroup">
        {sizes.map(item => {
          const [w, h] = parseSize(item) ?? [1, 1]
          const chosen = !custom && size === item

          return (
            <button
              aria-checked={chosen}
              aria-label={item === 'auto' ? 'Auto' : `${ratioOf(item)}, ${item.replace('x', ' by ')} pixels`}
              key={item}
              onClick={() => {
                setCustom(false)
                updateDraft({ size: item })
              }}
              role="radio"
              type="button"
            >
              <i data-auto={item === 'auto' ? '' : undefined} style={{ aspectRatio: `${w} / ${h}` }} />
              {item === 'auto' ? 'Auto' : ratioOf(item)}
              <small>
                {item === 'auto' ? 'Any' : Math.max(w, h) >= 3840 ? '4K' : Math.max(w, h) >= 2048 ? '2K' : '1K'}
              </small>
            </button>
          )
        })}
        <button
          aria-checked={custom}
          onClick={() => {
            setCustom(true)

            if (!parseSize(size)) {
              updateDraft({ size: '1024x1024' })
            }
          }}
          role="radio"
          type="button"
        >
          <i data-custom="" />
          Custom
          <small>W × H</small>
        </button>
      </div>
      {custom && (
        <div className="image-size-custom">
          <Input
            aria-label="Width"
            inputMode="numeric"
            onChange={event => updateDraft({ size: `${event.target.value.replace(/\D/g, '')}x${height ?? ''}` })}
            size="sm"
            value={width ?? ''}
          />
          ×
          <Input
            aria-label="Height"
            inputMode="numeric"
            onChange={event => updateDraft({ size: `${width ?? ''}x${event.target.value.replace(/\D/g, '')}` })}
            size="sm"
            value={height ?? ''}
          />
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  )
}

/** Everything the chosen model lets you set, read from the provider rather than written here. */
export function ImageOptionsPanel() {
  const provider = useStore($imageProvider)
  const draft = useStore($imageDraft)

  if (!provider) {
    return null
  }

  const { models, options } = provider
  const transparent = draft.background === 'transparent'

  return (
    <div className="image-options">
      <SizePicker options={options} />
      <Choice
        label="Quality"
        onChange={quality => updateDraft({ quality })}
        value={draft.quality}
        values={options.qualities}
      />
      <Choice
        label="Background"
        onChange={background => updateDraft({ background })}
        value={draft.background}
        values={options.backgrounds}
      />
      <Choice
        label="Format"
        onChange={format => updateDraft({ format })}
        value={transparent ? (options.transparent_formats[0] ?? 'png') : draft.format}
        values={transparent ? options.transparent_formats : options.output_formats}
      />
      {!transparent && options.compression_formats.includes(draft.format) && (
        <Row label="Compression">
          <Slider
            aria-label="Compression"
            max={100}
            min={0}
            onChange={event => updateDraft({ compression: Number(event.target.value) })}
            value={draft.compression}
          />
          <output>{draft.compression}</output>
        </Row>
      )}
      <Row label="Images">
        <Slider
          aria-label="How many images"
          max={options.max_images}
          min={1}
          onChange={event => updateDraft({ n: Number(event.target.value) })}
          value={draft.n}
        />
        <output>{draft.n}</output>
      </Row>
      {options.max_partial_images > 0 && draft.n <= options.max_streamed_images && (
        <Row label="Live previews">
          <Slider
            aria-label="Live previews"
            max={options.max_partial_images}
            min={0}
            onChange={event => updateDraft({ partials: Number(event.target.value) })}
            value={draft.partials}
          />
          <output>{draft.partials}</output>
        </Row>
      )}
      {options.complexities.length > 0 && (
        <Choice
          label="Complexity"
          onChange={complexity => updateDraft({ complexity: complexity === 'auto' ? '' : complexity })}
          value={draft.complexity || 'auto'}
          values={['auto', ...options.complexities]}
        />
      )}
      {options.moderations.length > 1 && (
        <Choice
          label="Content filter"
          onChange={moderation => updateDraft({ moderation })}
          value={draft.moderation}
          values={options.moderations}
        />
      )}
      {models.length > 1 && (
        <Choice
          label="Deployment"
          onChange={model => updateDraft({ model })}
          value={draft.model || (provider.default_model ?? models[0]!)}
          values={models}
        />
      )}
    </div>
  )
}
