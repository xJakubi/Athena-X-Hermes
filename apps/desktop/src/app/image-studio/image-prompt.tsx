import { useStore } from '@nanostores/react'
import { type ClipboardEvent, type DragEvent, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

import { readFileAsDataUrl, useImageSrc } from './image-src'
import {
  $imageDraft,
  $imageError,
  $imageJob,
  $imageMask,
  $imageProvider,
  $imageReferences,
  addReferences,
  createImages,
  type ImageReference,
  removeReference,
  sizeProblem,
  updateDraft
} from './images-store'

function Reference({ masked, onMask, reference }: { masked: boolean; onMask?: () => void; reference: ImageReference }) {
  const src = useImageSrc(reference.source, { thumb: true })

  return (
    <li data-masked={masked ? '' : undefined}>
      {src && <img alt={reference.name} src={src} />}
      {onMask && (
        <button onClick={onMask} type="button">
          {masked ? 'Area set' : 'Pick area'}
        </button>
      )}
      <button aria-label={`Remove ${reference.name}`} onClick={() => removeReference(reference.id)} type="button">
        <svg aria-hidden viewBox="0 0 12 12">
          <path d="M3 3l6 6M9 3l-6 6" />
        </svg>
      </button>
    </li>
  )
}

/** The prompt, the images it starts from, and the button. Images can be dropped, pasted or picked. */
export function ImagePrompt({ onMask }: { onMask: (source: string) => void }) {
  const draft = useStore($imageDraft)
  const provider = useStore($imageProvider)
  const references = useStore($imageReferences)
  const mask = useStore($imageMask)
  const job = useStore($imageJob)
  const picker = useRef<HTMLInputElement | null>(null)
  const [over, setOver] = useState(false)
  const options = provider?.options
  const ready = Boolean(
    provider?.configured && draft.prompt.trim() && !job && options && !sizeProblem(draft.size, options.size_rules)
  )

  const take = async (files: readonly File[]) => {
    const limit = options?.max_input_bytes ?? Infinity
    const accepted = options?.input_formats.map(format => `image/${format}`) ?? []
    const usable = files.filter(file => accepted.includes(file.type) && file.size <= limit)

    if (usable.length < files.length) {
      $imageError.set(`Only PNG, JPEG and WebP images up to ${Math.floor(limit / 1024 ** 2)} MB can be used.`)
    }

    addReferences(
      await Promise.all(usable.map(async file => ({ name: file.name, source: await readFileAsDataUrl(file) })))
    )
  }

  const dropped = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    void take([...event.dataTransfer.files])
  }

  const pasted = (event: ClipboardEvent) => {
    const files = [...event.clipboardData.files]

    if (files.length) {
      event.preventDefault()
      void take(files)
    }
  }

  const label = references.length ? (mask ? 'Change area' : 'Edit') : draft.n > 1 ? `Create ${draft.n}` : 'Create'

  return (
    <form
      className="image-prompt"
      data-over={over ? '' : undefined}
      onDragLeave={() => setOver(false)}
      onDragOver={event => {
        event.preventDefault()
        setOver(true)
      }}
      onDrop={dropped}
      onSubmit={event => {
        event.preventDefault()

        if (ready) {
          void createImages()
        }
      }}
    >
      {references.length > 0 && (
        <ul>
          {references.map((reference, index) => (
            <Reference
              key={reference.id}
              masked={index === 0 && mask !== null}
              onMask={index === 0 && options?.mask ? () => onMask(reference.source) : undefined}
              reference={reference}
            />
          ))}
        </ul>
      )}
      <Textarea
        aria-label="Describe the image"
        maxLength={options?.max_prompt_chars}
        onChange={event => updateDraft({ prompt: event.target.value })}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
        onPaste={pasted}
        placeholder={references.length ? 'What should change?' : 'Describe the image'}
        rows={1}
        value={draft.prompt}
      />
      <div>
        <Button onClick={() => picker.current?.click()} size="sm" type="button" variant="ghost">
          Add images
        </Button>
        {references.length > 0 && (
          <span>
            {references.length} of {options?.max_input_images ?? references.length}
          </span>
        )}
        <Button disabled={!ready} type="submit">
          {label}
        </Button>
      </div>
      <input
        accept={options?.input_formats.map(format => `image/${format}`).join(',')}
        hidden
        multiple
        onChange={event => {
          void take([...(event.target.files ?? [])])
          event.target.value = ''
        }}
        ref={picker}
        type="file"
      />
    </form>
  )
}
