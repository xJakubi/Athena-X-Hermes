import './profile-page.css'

import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useState } from 'react'

import { PageLoader } from '@/components/page-loader'
import { Button } from '@/components/ui/button'
import { $gateway } from '@/store/gateway'
import {
  $profileCard,
  loadProfileCard,
  type ProfileCard,
  type ProfileResource,
  saveProfileCard
} from '@/store/profile-card'
import { $gatewayState } from '@/store/session'

import type { ActivityCalendar } from './activity'
import { ActivityCalendarView } from './activity-calendar'

type TextField = 'about' | 'likes' | 'notes' | 'replies'

const FIELDS: readonly { hint: string; id: TextField; label: string }[] = [
  { hint: 'What you do, where you are, what you are working on', id: 'about', label: 'About me' },
  { hint: 'Length, tone, language, what to leave out', id: 'replies', label: 'How I like my replies' },
  { hint: 'Designs, tools, music, anything with a taste to it', id: 'likes', label: 'Things I like' },
  { hint: 'Anything else worth knowing every time', id: 'notes', label: 'Notes' }
]

const EMPTY_RESOURCE: ProfileResource = { note: '', title: '', url: '' }

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** A field that saves when you leave it, and only if it changed. Refused text stays, so it can be corrected. */
function useDraft(value: string, save: (value: string) => Promise<boolean>) {
  const [draft, setDraft] = useState<null | string>(null)

  const leave = async () => {
    if (draft !== null && (draft === value || (await save(draft)))) {
      // Unless he came back and typed on while it was saving.
      setDraft(now => (now === draft ? null : now))
    }
  }

  return {
    onBlur: () => void leave(),
    onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
    value: draft ?? value
  }
}

function CardField({ card, field, save }: { card: ProfileCard; field: (typeof FIELDS)[number]; save: Save }) {
  const draft = useDraft(card[field.id], value => save({ [field.id]: value }))

  return (
    <label className="profile-field">
      <span>{field.label}</span>
      <textarea placeholder={field.hint} rows={3} {...draft} />
    </label>
  )
}

/** False when it was refused; the page then says why. */
type Save = (changes: Partial<ProfileCard>) => Promise<boolean>

function ResourceRow({
  onChange,
  onRemove,
  resource
}: {
  onChange: (resource: ProfileResource) => Promise<boolean>
  onRemove: () => void
  resource: ProfileResource
}) {
  const title = useDraft(resource.title, value => onChange({ ...resource, title: value }))
  const url = useDraft(resource.url, value => onChange({ ...resource, url: value }))
  const note = useDraft(resource.note, value => onChange({ ...resource, note: value }))

  return (
    <li>
      <input aria-label="Name" placeholder="Name" {...title} />
      <input aria-label="Link or folder" placeholder="https:// or C:\folder" {...url} />
      <input aria-label="What it is for" placeholder="What it is for" {...note} />
      <Button aria-label={`Remove ${resource.title || 'resource'}`} onClick={onRemove} size="sm" variant="ghost">
        Remove
      </Button>
    </li>
  )
}

/** A resource needs somewhere to point before it can be saved, so an unfinished one waits here. */
function Resources({ card, save }: { card: ProfileCard; save: Save }) {
  const [unsaved, setUnsaved] = useState<null | ProfileResource>(null)
  const { resources } = card

  return (
    <section className="profile-resources">
      <h2>Resources</h2>
      <ul>
        {resources.map((resource, index) => (
          <ResourceRow
            key={`${resource.url}${index}`}
            onChange={next => save({ resources: resources.with(index, next) })}
            onRemove={() => void save({ resources: resources.toSpliced(index, 1) })}
            resource={resource}
          />
        ))}
        {unsaved && (
          <ResourceRow
            key="unsaved"
            onChange={async next => {
              if (!next.url.trim()) {
                setUnsaved(next)

                return true
              }

              const saved = await save({ resources: [...resources, next] })

              if (saved) {
                setUnsaved(null)
              }

              return saved
            }}
            onRemove={() => setUnsaved(null)}
            resource={unsaved}
          />
        )}
      </ul>
      {!unsaved && (
        <Button onClick={() => setUnsaved(EMPTY_RESOURCE)} size="sm" variant="secondary">
          Add a resource
        </Button>
      )}
    </section>
  )
}

function useActivity(login: string | undefined) {
  const [calendar, setCalendar] = useState<ActivityCalendar | null>(null)
  const [error, setError] = useState<null | string>(null)

  const load = useCallback(async (refresh: boolean) => {
    try {
      setCalendar((await $gateway.get()?.request<ActivityCalendar>('activity.calendar', { refresh }, 60_000)) ?? null)
      setError(null)
    } catch (failure) {
      setError(messageOf(failure))
    }
  }, [])

  useEffect(() => {
    if (login !== undefined) {
      void load(false)
    }
  }, [load, login])

  return { calendar, error, refresh: () => void load(true) }
}

/** Who the user is, in his words. Hermes reads it at the start of every new chat. */
export function ProfilePage() {
  const card = useStore($profileCard)
  const connected = useStore($gatewayState) === 'open'
  const [status, setStatus] = useState<{ error?: boolean; text: string } | null>(null)
  const activity = useActivity(connected ? card?.github : undefined)

  useEffect(() => {
    if (connected) {
      loadProfileCard().catch(error => setStatus({ error: true, text: messageOf(error) }))
    }
  }, [connected])

  const save: Save = async changes => {
    try {
      await saveProfileCard(changes)
      setStatus({ text: 'Saved' })

      return true
    } catch (error) {
      setStatus({ error: true, text: messageOf(error) })

      return false
    }
  }

  const name = useDraft(card?.name ?? '', value => save({ name: value }))
  const github = useDraft(card?.github ?? '', value => save({ github: value }))

  if (!card) {
    return status?.error ? <p className="profile-error">{status.text}</p> : <PageLoader label="Loading your profile" />
  }

  return (
    <div className="profile-page">
      <div className="profile-art" />
      <header>
        <input aria-label="Your name" className="profile-name" placeholder="Your name" {...name} />
        <p>
          Hermes reads this page at the start of every new chat.
          <span data-error={status?.error ? '' : undefined} role="status">
            {status?.text}
          </span>
        </p>
      </header>
      {activity.calendar ? (
        <ActivityCalendarView calendar={activity.calendar} />
      ) : (
        <p className="activity-waiting">{activity.error ?? 'Counting your year'}</p>
      )}
      <div className="profile-github">
        <label>
          GitHub name
          <input placeholder="your-login" spellCheck={false} {...github} />
        </label>
        {card.github && (
          <Button onClick={activity.refresh} size="sm" variant="ghost">
            Refresh
          </Button>
        )}
      </div>
      <div className="profile-fields">
        {FIELDS.map(field => (
          <CardField card={card} field={field} key={field.id} save={save} />
        ))}
      </div>
      <Resources card={card} save={save} />
    </div>
  )
}
