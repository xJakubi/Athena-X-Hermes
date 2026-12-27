import './ask.css'

import { useQuery } from '@tanstack/react-query'
import {
  type KeyboardEvent,
  type RefObject,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { getHermesConfigSchema } from '@/hermes'
import { useI18n } from '@/i18n'
import { Search, X } from '@/lib/icons'
import { isEditableTarget } from '@/lib/keybinds/combo'
import { typeToFocusChar } from '@/lib/keybinds/composer-focus-keys'
import { $commandPaletteOpen } from '@/store/command-palette'

import { useHermesConfigRecord } from '../../hooks/use-config-record'
import { metalWorks, type Paint, type Painter } from '../../metal/engine'
import { type MetalHandle, MetalSurface } from '../../metal/metal-surface'
import { CAPABILITIES_ROUTE } from '../../routes'
import { useSettingsSearchCatalog } from '../use-settings-search'

import { AskAnswer } from './ask-answer'
import { ASK_COPY } from './ask-copy'
import { askEntries, type AskSetting, ownEntries } from './ask-entries'
import { askSettings, buildAskIndex, namesSomething } from './ask-match'
import { type AskMetal, createAskMetal } from './ask-metal'

/** Glow and overshoot reach this far past the metal. */
const PAD = 36
const DIALOG = '[aria-modal="true"], [role="alertdialog"], [role="dialog"][aria-labelledby]'
const FIRST_CONTROL = '.ask-does :is(button, input):not(:disabled)'

interface AskAnswersProps {
  metal: AskMetal
  onCommit: () => void
  pages: readonly AskSetting[]
  query: string
}

/** Mounted once something is typed, so the settings home itself waits for no list. */
function AskAnswers({ metal, onCommit, pages, query }: AskAnswersProps) {
  const { locale, t } = useI18n()

  const { configEntries, credentialEntries, pluginEntries, settingEntries, subpageEntries } =
    useSettingsSearchCatalog(true)

  const configQuery = useHermesConfigRecord()

  const { data: schema } = useQuery({
    queryFn: () => getHermesConfigSchema(),
    queryKey: ['hermes-config-schema'],
    staleTime: 5 * 60 * 1000
  })

  const kept = { config: configQuery.data, fields: schema?.fields, writeScope: configQuery.writeScope }

  const settings = useMemo<AskSetting[]>(
    () => [
      ...ownEntries(t, locale),
      ...askEntries([...settingEntries, ...configEntries]),
      ...pages,
      ...askEntries([...subpageEntries, ...credentialEntries]),
      ...pluginEntries.map(({ context, description, id, keywords, label, plugin }) => ({
        hint: description,
        href: `${CAPABILITIES_ROUTE}?tab=plugins&plugin=${encodeURIComponent(plugin)}`,
        id,
        name: label,
        page: context,
        words: keywords
      }))
    ],
    [configEntries, credentialEntries, locale, pages, pluginEntries, settingEntries, subpageEntries, t]
  )

  const index = useMemo(() => buildAskIndex(settings), [settings])

  const answers = useMemo(
    () =>
      askSettings(index, query).flatMap(match => {
        const setting = settings.find(each => each.id === match.id)

        return setting ? [{ match, setting }] : []
      }),
    [index, query, settings]
  )

  useLayoutEffect(onCommit)

  if (!answers.length) {
    return namesSomething(index, query) ? (
      <p className="ask-hint ask-nothing" role="status">
        {ASK_COPY.nothing}
      </p>
    ) : (
      <p className="ask-hint">{ASK_COPY.hint}</p>
    )
  }

  return (
    <>
      <p className="sr-only" role="status">
        {ASK_COPY.found(answers.map(({ setting }) => setting.name))}
      </p>
      <ul aria-label={ASK_COPY.answers} className="ask-cards">
        {answers.map(({ match, setting }) => (
          <AskAnswer
            kept={kept}
            key={setting.id}
            match={match}
            onChange={id => {
              metal.flash(id)
              onCommit()
            }}
            ref={card => {
              if (card) {
                metal.cards.set(setting.id, card)
              }

              return () => void metal.cards.delete(setting.id)
            }}
            setting={setting}
          />
        ))}
      </ul>
    </>
  )
}

/** Typing anywhere on the page is asking: the letter lands in the bar, wherever the focus was. */
function useTypeToAsk(input: RefObject<HTMLInputElement | null>, append: (letter: string) => void) {
  useEffect(() => {
    // Before the settings page's own listener, which would open the search panel with that letter.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ($commandPaletteOpen.get() || isEditableTarget(event.target) || document.querySelector(DIALOG)) {
        return
      }

      const letter = typeToFocusChar(event)

      if (letter === null || letter === ' ' || !input.current) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      input.current.focus()
      append(letter)
    }

    window.addEventListener('keydown', onKeyDown, { capture: true })

    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [append, input])
}

/** One bar to say what you want in; the settings that do it melt out of it with their real controls. */
export function AskBar({ pages }: { pages: readonly AskSetting[] }) {
  const [query, setQuery] = useState('')
  // The letters show at once; finding the settings may take a frame longer.
  const asked = useDeferredValue(query)
  const asking = asked.trim() !== ''
  const [metal] = useState(createAskMetal)
  const [works] = useState(metalWorks)
  const input = useRef<HTMLInputElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const found = useRef<HTMLDivElement>(null)
  const surface = useRef<MetalHandle | null>(null)

  const [painter] = useState<Painter>(
    () => (paint: Paint) => metal.frame({ bar: bar.current, found: found.current, room: room.current }, paint)
  )

  const [onCommit] = useState(() => () => {
    metal.hold(room.current)
    surface.current?.wake()
  })

  const [append] = useState(() => (letter: string) => setQuery(now => now + letter))

  useTypeToAsk(input, append)
  useLayoutEffect(onCommit, [asking, onCommit])

  // After the page took the focus for itself: it has to remember first who had it, to give it back on closing.
  useEffect(() => input.current?.focus({ preventScroll: true }), [])

  useEffect(() => {
    if (!works || !found.current) {
      return
    }

    const sizes = new ResizeObserver(() => surface.current?.wake())

    sizes.observe(found.current)

    return () => sizes.disconnect()
  }, [works])

  const clear = () => {
    setQuery('')
    input.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && query && !event.defaultPrevented) {
      event.preventDefault()
      clear()
    }
  }

  // Enter goes to the first change on offer and does not make it: a setting changes by its own control only.
  const onInputKeyDown = (event: KeyboardEvent) => {
    if ((event.key !== 'Enter' && event.key !== 'ArrowDown') || event.nativeEvent.isComposing) {
      return
    }

    const first = found.current?.querySelector<HTMLElement>(FIRST_CONTROL)

    if (first) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <section aria-label={ASK_COPY.ask} className="ask" data-plain={works ? undefined : ''} onKeyDown={onKeyDown}>
      <div className="ask-metal">
        <MetalSurface handle={surface} pad={PAD} painter={painter} />
      </div>
      <div className="ask-bar" onClick={() => input.current?.focus()} ref={bar}>
        <Search aria-hidden className="ask-lens" />
        <input
          aria-label={ASK_COPY.ask}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          onChange={event => setQuery(event.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder={ASK_COPY.ask}
          ref={input}
          spellCheck={false}
          type="text"
          value={query}
        />
        {query && (
          <button aria-label={ASK_COPY.clear} className="ask-clear" onClick={clear} type="button">
            <X aria-hidden />
          </button>
        )}
      </div>
      <div className="ask-room" ref={room}>
        <div className="ask-found" ref={found}>
          {asking ? (
            <AskAnswers metal={metal} onCommit={onCommit} pages={pages} query={asked} />
          ) : (
            <p className="ask-hint">{ASK_COPY.hint}</p>
          )}
        </div>
      </div>
    </section>
  )
}
