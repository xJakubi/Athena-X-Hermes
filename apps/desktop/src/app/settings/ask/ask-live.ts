import { atom, computed, onMount, type ReadableAtom } from 'nanostores'

import type { useI18n } from '@/i18n'
import { languageOptions } from '@/i18n'
import { COMPLETION_SOUND_VARIANTS, previewCompletionSound } from '@/lib/completion-sound'
import { $chatTextScale, CHAT_TEXT_SCALE_PRESETS, setChatTextScale } from '@/store/chat-text-scale'
import {
  $completionSoundVariantId,
  $completionSoundVolume,
  DEFAULT_COMPLETION_SOUND_VARIANT_ID,
  MAX_COMPLETION_SOUND_VOLUME,
  MIN_COMPLETION_SOUND_VOLUME,
  NO_COMPLETION_SOUND_VARIANT_ID,
  setCompletionSoundVariantId,
  setCompletionSoundVolume
} from '@/store/completion-sound'
import { $composerAutopredict, setComposerAutopredict } from '@/store/composer-autopredict'
import { $composerPopoutGesturesEnabled, setComposerPopoutGesturesEnabled } from '@/store/composer-popout'
import { $disableF12, setDisableF12 } from '@/store/disable-f12'
import { $edgeHoverReveal, setEdgeHoverReveal } from '@/store/edge-hover-reveal'
import { $embedMode, setEmbedMode } from '@/store/embed-consent'
import { $hapticsMuted, setHapticsMuted } from '@/store/haptics'
import { recordIaAction } from '@/store/ia-metrics'
import { themeModePick } from '@/store/ia-metrics-contract'
import { $interfaceMode, INTERFACE_MODES, selectInterfaceMode } from '@/store/interface-mode'
import { $introSplash, setIntroSplash } from '@/store/intro-splash'
import { $keepAwakeMode, setKeepAwakeMode } from '@/store/keep-awake'
import { $fileBrowserOpen, setFileBrowserOpen } from '@/store/layout'
import { $showModelPricing, setShowModelPricing } from '@/store/model-pricing'
import {
  $nativeNotifyPrefs,
  NATIVE_NOTIFICATION_KINDS,
  setNativeNotifyEnabled,
  setNativeNotifyKind
} from '@/store/native-notifications'
import { notifyError } from '@/store/notifications'
import { $portalAccent, isCustomAccent, pickPortalAccent, PORTAL_ACCENTS } from '@/store/portal-accent'
import { $portalDensity, setPortalDensity } from '@/store/portal-density'
import { $portalReadingWidth, PORTAL_READING_WIDTHS, setPortalReadingWidth } from '@/store/portal-reading-width'
import { $portalSidebarStyle, PORTAL_SIDEBAR_STYLES, setPortalSidebarStyle } from '@/store/portal-sidebar-style'
import { $reactionsEnabled, setReactionsEnabled } from '@/store/reactions-enabled'
import { $reasoningCollapsedByDefault, setReasoningCollapsedByDefault } from '@/store/reasoning-disclosure'
import { $textDirection, setTextDirection, TEXT_DIRECTIONS } from '@/store/text-direction'
import { $hideThreadTimeline, setHideThreadTimeline } from '@/store/thread-timeline'
import { $tipsEnabled, setTipsEnabled } from '@/store/tips'
import { $hideCodeDiffs, $toolViewMode, setHideCodeDiffs, setToolViewMode } from '@/store/tool-view'
import { $toursEnabled, setToursEnabled } from '@/store/tours'
import {
  $translucency,
  setTranslucency,
  TRANSLUCENCY_MAX,
  TRANSLUCENCY_MIN,
  TRANSLUCENCY_STEP
} from '@/store/translucency'
import { $userBubbleTransparency, setUserBubbleTransparency } from '@/store/user-bubble-transparency'
import { $autoSpeakReplies, setAutoSpeakReplies } from '@/store/voice-prefs'
import { $zoomPercent, setZoomPercent } from '@/store/zoom'
import type { useTheme } from '@/themes/context'
import { PORTAL_SKIN_NAME } from '@/themes/presets'

import type { COMPANION_SIZES } from '../../companion/companion-store'
import { $companion, type CompanionSettings, setCompanion } from '../../companion/companion-store'
import { $artworkChoice, NO_ARTWORK, setArtworkShown } from '../../redesign/artwork'
import { readingWidthLabels } from '../appearance-advanced-copy'
import { appearanceThemeCopy } from '../appearance-theme-copy'
import { notificationKindSettingId, SETTING_IDS } from '../settings-manifest'

import type { AskLive } from './ask-offer'

/** What a setting needs besides its own store: the words on the options, and the two settings React holds. */
export interface AskTools {
  i18n: ReturnType<typeof useI18n>
  theme: ReturnType<typeof useTheme>
}

export interface AskSource {
  live: (value: unknown, tools: AskTools) => AskLive
  store: ReadableAtom<unknown>
}

const from = <T>(store: ReadableAtom<T>, live: (value: T, tools: AskTools) => AskLive): AskSource => ({
  live: (value, tools) => live(value as T, tools),
  store
})

const toggle = (store: ReadableAtom<boolean>, set: (on: boolean) => void, reversed = false): AskSource =>
  from(store, on => ({ kind: 'switch', on, reversed, set }))

/** For the settings that live in React and not in a store. */
const $nothing = atom(null)

const PERCENTS = ['90', '100', '110', '125', '150', '175'] as const
const percent = (value: number) => `${value}%`
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

const $tipsAndTours = computed([$tipsEnabled, $toursEnabled], (tips, tours) => tips || tours)
const $doneSound = computed([$completionSoundVariantId, $completionSoundVolume], (variant, volume) => ({
  variant,
  volume
}))

const $lessMotion = atom(false)

onMount($lessMotion, () => {
  const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const read = () => $lessMotion.set(query?.matches ?? false)

  read()
  query?.addEventListener?.('change', read)

  return () => query?.removeEventListener?.('change', read)
})

const companion = (key: 'cheeky' | 'shown' | 'talks' | 'wanders') =>
  from($companion, (him: CompanionSettings) => ({
    // What he does only matters while he is there.
    disabled: key !== 'shown' && !him.shown,
    kind: 'switch',
    on: him[key],
    set: on => setCompanion({ [key]: on })
  }))

const { advanced, appearance, notifications } = SETTING_IDS

/**
 * Every setting that has a small control, by the id it has in the index. The rest open their page. These are the same
 * stores the settings pages write to, so a change here is the change there.
 */
export const ASK_SOURCES: Readonly<Record<string, AskSource>> = {
  'ask:accent': from($portalAccent, accent => ({
    kind: 'choice',
    options: [
      ...PORTAL_ACCENTS.map(id => ({ id, label: capital(id) })),
      ...(isCustomAccent(accent) ? [{ id: accent, label: `Your own, ${accent}` }] : [])
    ],
    set: id => {
      const next = PORTAL_ACCENTS.find(each => each === id)

      if (next) {
        pickPortalAccent(next)
      }
    },
    value: accent
  })),
  'ask:animations': from($lessMotion, less => ({ kind: 'fact', text: less ? 'Off' : 'On' })),
  'ask:color-mode': from($nothing, (_, { i18n: { t }, theme }) => ({
    kind: 'choice',
    options: (['light', 'dark', 'system'] as const).map(id => ({ id, label: t.settings.modeOptions[id].label })),
    set: id => {
      const mode = id === 'light' || id === 'dark' ? id : 'system'
      const pick = themeModePick(mode)

      theme.setMode(mode)

      if (pick) {
        recordIaAction(pick)
      }
    },
    value: theme.mode
  })),
  'ask:companion': companion('shown'),
  'ask:companion-cheeky': companion('cheeky'),
  'ask:companion-size': from($companion, ({ size }) => ({
    kind: 'choice',
    options: (['small', 'medium', 'large'] as const satisfies readonly (keyof typeof COMPANION_SIZES)[]).map(id => ({
      id,
      label: capital(id)
    })),
    ordered: true,
    set: id => setCompanion({ size: id === 'small' || id === 'large' ? id : 'medium' }),
    value: size
  })),
  'ask:companion-talks': companion('talks'),
  'ask:companion-walks': companion('wanders'),
  'ask:read-aloud': toggle($autoSpeakReplies, on => void setAutoSpeakReplies(on)),
  [`setting:${advanced.disableF12}`]: toggle($disableF12, setDisableF12),
  [`setting:${advanced.keepAwake}`]: from($keepAwakeMode, (mode, { i18n: { t } }) => ({
    kind: 'choice',
    off: 'off',
    on: 'always',
    options: [
      { id: 'off', label: t.settings.config.keepAwakeOff },
      { id: 'while-working', label: t.settings.config.keepAwakeWhileWorking },
      { id: 'always', label: t.settings.config.keepAwakeAlways }
    ],
    set: id => setKeepAwakeMode(id === 'off' || id === 'always' ? id : 'while-working'),
    value: mode
  })),
  [`setting:${appearance.artwork}`]: from($artworkChoice, (choice, { theme }) => ({
    disabled: theme.themeName !== PORTAL_SKIN_NAME,
    kind: 'switch',
    on: theme.themeName === PORTAL_SKIN_NAME && choice !== NO_ARTWORK,
    set: setArtworkShown
  })),
  [`setting:${appearance.chatTextScale}`]: from($chatTextScale, scale => ({
    kind: 'range',
    leap: 1,
    max: CHAT_TEXT_SCALE_PRESETS.length - 1,
    min: 0,
    say: at => percent(CHAT_TEXT_SCALE_PRESETS[at] ?? scale),
    set: at => setChatTextScale(CHAT_TEXT_SCALE_PRESETS[at] ?? scale),
    step: 1,
    value: CHAT_TEXT_SCALE_PRESETS.indexOf(scale)
  })),
  [`setting:${appearance.composerAutopredict}`]: toggle($composerAutopredict, setComposerAutopredict),
  [`setting:${appearance.composerPopout}`]: toggle($composerPopoutGesturesEnabled, setComposerPopoutGesturesEnabled),
  [`setting:${appearance.edgeHoverReveal}`]: toggle($edgeHoverReveal, setEdgeHoverReveal),
  [`setting:${appearance.embeds}`]: from($embedMode, (mode, { i18n: { t } }) => ({
    kind: 'choice',
    off: 'off',
    on: 'always',
    options: [
      { id: 'off', label: t.settings.appearance.embedsOff },
      { id: 'ask', label: t.settings.appearance.embedsAsk },
      { id: 'always', label: t.settings.appearance.embedsAlways }
    ],
    set: id => setEmbedMode(id === 'off' || id === 'always' ? id : 'ask'),
    value: mode
  })),
  [`setting:${appearance.fileBrowser}`]: toggle($fileBrowserOpen, setFileBrowserOpen),
  [`setting:${appearance.hideCodeDiffs}`]: toggle($hideCodeDiffs, setHideCodeDiffs, true),
  [`setting:${appearance.hideThreadTimeline}`]: toggle($hideThreadTimeline, setHideThreadTimeline, true),
  [`setting:${appearance.interfaceMode}`]: from($interfaceMode, (mode, { i18n: { t } }) => ({
    kind: 'choice',
    options: INTERFACE_MODES.map(id => ({ id, label: t.interfaceMode[id].label })),
    set: id => selectInterfaceMode(id === 'simple' ? id : 'advanced'),
    value: mode
  })),
  [`setting:${appearance.introSplash}`]: toggle($introSplash, setIntroSplash),
  [`setting:${appearance.language}`]: from($nothing, (_, { i18n: { locale, setLocale, t } }) => ({
    kind: 'choice',
    options: languageOptions().map(option => ({ id: option.id, label: option.endonym })),
    set: id => void setLocale(id).catch((error: unknown) => notifyError(error, t.language.saveError)),
    value: locale
  })),
  [`setting:${appearance.modelPricing}`]: toggle($showModelPricing, setShowModelPricing),
  [`setting:${appearance.reactions}`]: toggle($reactionsEnabled, setReactionsEnabled),
  [`setting:${appearance.readingWidth}`]: from($portalReadingWidth, (width, { i18n: { locale } }) => {
    const labels = readingWidthLabels(locale)

    return {
      kind: 'choice',
      options: PORTAL_READING_WIDTHS.map(id => ({ id, label: labels[id] })),
      ordered: true,
      set: id => setPortalReadingWidth(PORTAL_READING_WIDTHS.find(each => each === id) ?? width),
      value: width
    }
  }),
  [`setting:${appearance.reasoningCollapsed}`]: toggle($reasoningCollapsedByDefault, setReasoningCollapsedByDefault),
  [`setting:${appearance.sessionDensity}`]: from($portalDensity, (density, { i18n: { t } }) => ({
    kind: 'choice',
    options: [
      { id: 'compact', label: t.settings.appearance.sessionDensityCompact },
      { id: 'comfortable', label: t.settings.appearance.sessionDensityComfortable }
    ],
    ordered: true,
    set: id => setPortalDensity(id === 'compact' ? id : 'comfortable'),
    value: density
  })),
  [`setting:${appearance.sidebarStyle}`]: from($portalSidebarStyle, (style, { i18n: { locale } }) => {
    const views = appearanceThemeCopy(locale).sidebarViews

    return {
      kind: 'choice',
      // From the tightest to the roomiest.
      options: [...PORTAL_SIDEBAR_STYLES].reverse().map(id => ({ id, label: views[id][0] })),
      ordered: true,
      set: id => setPortalSidebarStyle(PORTAL_SIDEBAR_STYLES.find(each => each === id) ?? style),
      value: style
    }
  }),
  [`setting:${appearance.textDirection}`]: from($textDirection, (direction, { i18n: { t } }) => ({
    kind: 'choice',
    options: TEXT_DIRECTIONS.map(id => ({ id, label: t.settings.appearance.textDirection[id] })),
    set: id => setTextDirection(TEXT_DIRECTIONS.find(each => each === id) ?? direction),
    value: direction
  })),
  [`setting:${appearance.theme}`]: from($nothing, (_, { theme }) => ({
    kind: 'choice',
    options: theme.availableThemes.map(({ label, name }) => ({ id: name, label })),
    set: theme.setTheme,
    value: theme.themeName
  })),
  [`setting:${appearance.tips}`]: toggle($tipsAndTours, on => {
    setTipsEnabled(on)
    setToursEnabled(on)
  }),
  [`setting:${appearance.toolView}`]: from($toolViewMode, (mode, { i18n: { t } }) => ({
    kind: 'choice',
    options: [
      { id: 'product', label: t.settings.appearance.redesign.product },
      { id: 'technical', label: t.settings.appearance.technical }
    ],
    set: id => setToolViewMode(id === 'technical' ? id : 'product'),
    value: mode
  })),
  [`setting:${appearance.translucency}`]: from($translucency, ({ intensity }) => ({
    kind: 'range',
    leap: 15,
    max: TRANSLUCENCY_MAX,
    min: TRANSLUCENCY_MIN,
    say: percent,
    set: setTranslucency,
    step: TRANSLUCENCY_STEP,
    value: intensity
  })),
  // A list and not a slider: the window grows under the pointer, and a slider would run away from the hand.
  [`setting:${appearance.uiScale}`]: from($zoomPercent, zoom => ({
    kind: 'choice',
    options: [...new Set([...PERCENTS.map(Number), Math.round(zoom)])]
      .sort((a, b) => a - b)
      .map(value => ({ id: String(value), label: percent(value) })),
    ordered: true,
    set: id => setZoomPercent(Number(id)),
    value: String(Math.round(zoom))
  })),
  [`setting:${appearance.userBubble}`]: from($userBubbleTransparency, value => ({
    kind: 'range',
    leap: 25,
    max: 100,
    min: 0,
    say: percent,
    set: setUserBubbleTransparency,
    step: 5,
    value
  })),
  [`setting:${notifications.completionSound}`]: from($completionSoundVariantId, variant => ({
    kind: 'choice',
    off: String(NO_COMPLETION_SOUND_VARIANT_ID),
    // Any sound is "on"; only from silence does it need one to begin with.
    on: String(variant === NO_COMPLETION_SOUND_VARIANT_ID ? DEFAULT_COMPLETION_SOUND_VARIANT_ID : variant),
    options: COMPLETION_SOUND_VARIANTS.map(({ id, name }) => ({ id: String(id), label: name })),
    set: id => {
      setCompletionSoundVariantId(Number(id))
      previewCompletionSound(Number(id))
    },
    value: String(variant)
  })),
  [`setting:${notifications.completionSoundVolume}`]: from($doneSound, ({ variant, volume }) => ({
    disabled: variant === NO_COMPLETION_SOUND_VARIANT_ID,
    kind: 'range',
    leap: 20,
    max: MAX_COMPLETION_SOUND_VOLUME,
    min: MIN_COMPLETION_SOUND_VOLUME,
    say: percent,
    set: setCompletionSoundVolume,
    step: 5,
    value: volume
  })),
  [`setting:${notifications.enableAll}`]: from($nativeNotifyPrefs, ({ enabled }) => ({
    kind: 'switch',
    on: enabled,
    set: setNativeNotifyEnabled
  })),
  [`setting:${notifications.muteSounds}`]: toggle($hapticsMuted, setHapticsMuted, true),
  ...Object.fromEntries(
    NATIVE_NOTIFICATION_KINDS.map(kind => [
      `setting:${notificationKindSettingId(kind)}`,
      from($nativeNotifyPrefs, ({ enabled, kinds }) => ({
        disabled: !enabled,
        kind: 'switch',
        on: enabled && kinds[kind],
        set: on => setNativeNotifyKind(kind, on)
      }))
    ])
  )
}

/** Switches that are kept in the agent's config, by index id. Every other yes-or-no field there is found by its key. */
export const ASK_CONFIG_SWITCHES: Readonly<Record<string, { fallback: boolean; field: string }>> = {
  [`setting:${appearance.resumeLastSession}`]: { fallback: true, field: 'display.resume_last_session' }
}
