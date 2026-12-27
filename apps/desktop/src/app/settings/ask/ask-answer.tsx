import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { type Ref, useLayoutEffect, useRef } from 'react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { getGlobalModelInfo, saveHermesConfig } from '@/hermes'
import { useI18n } from '@/i18n'
import { triggerHaptic } from '@/lib/haptics'
import { displayModelName } from '@/lib/model-status-label'
import { $activeConnectionId } from '@/store/connections'
import { notifyError } from '@/store/notifications'
import { $activeGatewayProfile } from '@/store/profile'
import { setShowReasoningFromConfig } from '@/store/reasoning-disclosure'
import { useTheme } from '@/themes/context'
import type { ConfigFieldSchema, HermesConfigRecord } from '@/types/hermes'

import { setHermesConfigCache, type useHermesConfigRecord } from '../../hooks/use-config-record'
import { configFieldValue, setNested } from '../helpers'

import { AskControl } from './ask-control'
import { ASK_COPY } from './ask-copy'
import type { AskSetting } from './ask-entries'
import { ASK_CONFIG_SWITCHES, ASK_SOURCES, type AskSource } from './ask-live'
import { type AskMatch, wishFor } from './ask-match'
import { type AskLive, offerFor } from './ask-offer'

/**
 * The agent's config, read once above the cards. A card that read it itself would refresh the list it came from, which
 * takes the card away while it loads, and so on for ever.
 */
export interface KeptSettings {
  config: HermesConfigRecord | undefined
  fields: Record<string, ConfigFieldSchema> | undefined
  writeScope: ReturnType<typeof useHermesConfigRecord>['writeScope']
}

interface AnswerProps {
  kept: KeptSettings
  match: AskMatch
  /** The setting was changed on its card. */
  onChange: (id: string) => void
  ref?: Ref<HTMLLIElement>
  setting: AskSetting
}

const CONFIG_FIELD = 'config-field:'
/** Whether the machine can do these at all is worked out on their own page. */
const ONLY_ON_PAGE = new Set(['browser.use_real_profile'])

function AnswerCard({ live, match, onChange, ref, setting }: AnswerProps & { live: AskLive | null }) {
  const navigate = useNavigate()
  const { hint, href, id, name, open, page } = setting
  const offer = offerFor(live, match, wishFor(id)?.words)
  const go = open ?? (href ? () => void navigate(href) : undefined)
  const does = useRef<HTMLDivElement>(null)
  const pressed = useRef(false)
  const settled = offer !== null && 'settled' in offer

  // The button that was pressed is gone once there is nothing left to change; the keyboard goes on at the control.
  useLayoutEffect(() => {
    if (settled && pressed.current) {
      pressed.current = false
      does.current?.querySelector<HTMLElement>('button, input')?.focus()
    }
  }, [settled])

  return (
    <li className="ask-card" data-ask={id} ref={ref}>
      <div className="ask-words">
        <span className="ask-name">
          <strong>{name}</strong>
          {live && go && (
            <button aria-label={ASK_COPY.home(name, page)} className="ask-page" onClick={go} type="button">
              {page}
            </button>
          )}
        </span>
        {hint && <p>{hint}</p>}
      </div>
      <div className="ask-does" ref={does}>
        {offer &&
          ('settled' in offer ? (
            <span className="ask-settled">{offer.settled}</span>
          ) : (
            <Button
              className="ask-offer"
              data-ask-first=""
              onClick={() => {
                triggerHaptic('selection')
                pressed.current = true
                offer.apply()
                onChange(id)
              }}
              size="sm"
              type="button"
            >
              {offer.label}
            </Button>
          ))}
        {live && <AskControl live={live} name={name} onChange={() => onChange(id)} />}
        {!live && go && (
          <Button aria-label={ASK_COPY.home(name, page)} onClick={go} size="sm" type="button" variant="outline">
            {ASK_COPY.open}
          </Button>
        )}
      </div>
    </li>
  )
}

function StoreAnswer({ source, ...props }: AnswerProps & { source: AskSource }) {
  const value = useStore(source.store)
  const theme = useTheme()
  const i18n = useI18n()

  return <AnswerCard {...props} live={source.live(value, { i18n, theme })} />
}

/** A yes-or-no setting that Hermes keeps in the agent's config: shown at once, put back when saving fails. */
function ConfigAnswer({ fallback, field, ...props }: AnswerProps & { fallback?: boolean; field: string }) {
  const { t } = useI18n()
  const { config, fields, writeScope } = props.kept
  const known = fallback !== undefined || fields?.[field]?.type === 'boolean'

  if (!config || !known || ONLY_ON_PAGE.has(field)) {
    return <AnswerCard {...props} live={null} />
  }

  const on = Boolean(configFieldValue(config, field) ?? fallback)

  const show = (next: boolean) => {
    setHermesConfigCache(record => (record ? setNested(record, field, next) : record))

    if (field === 'display.show_reasoning') {
      setShowReasoningFromConfig(next)
    }
  }

  const set = (next: boolean) => {
    show(next)
    // Only this one key: the rest of the record may have changed elsewhere since it was read.
    void saveHermesConfig(setNested({}, field, next), writeScope)
      .then(result => {
        if (!result.ok) {
          throw new Error(t.settings.config.autosaveFailed)
        }
      })
      .catch((error: unknown) => {
        show(on)
        notifyError(error, t.settings.config.autosaveFailed)
      })
  }

  return <AnswerCard {...props} live={{ kind: 'switch', on, set }} />
}

/** "Which model do I use" deserves the answer itself; changing it needs the whole page. */
function ModelAnswer(props: AnswerProps) {
  const connectionId = useStore($activeConnectionId)
  const profile = useStore($activeGatewayProfile)

  const { data } = useQuery({
    queryFn: () => getGlobalModelInfo(),
    queryKey: ['settings-ask-model', connectionId, profile],
    retry: false
  })

  const hint = data?.model ? `New chats start with ${displayModelName(data.model)}.` : props.setting.hint

  return <AnswerCard {...props} live={null} setting={{ ...props.setting, hint }} />
}

export function AskAnswer(props: AnswerProps) {
  const { id } = props.setting
  const source = ASK_SOURCES[id]

  if (source) {
    return <StoreAnswer {...props} source={source} />
  }

  const own = ASK_CONFIG_SWITCHES[id]

  if (own) {
    return <ConfigAnswer {...props} fallback={own.fallback} field={own.field} />
  }

  if (id.startsWith(CONFIG_FIELD)) {
    return <ConfigAnswer {...props} field={id.slice(CONFIG_FIELD.length)} />
  }

  return id === 'page:models' ? <ModelAnswer {...props} /> : <AnswerCard {...props} live={null} />
}
