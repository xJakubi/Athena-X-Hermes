import type { Translations } from '@/i18n'

import { COMPANION_NAME } from '../../companion/companion-store'
import { SETTINGS_ROUTE } from '../../routes'
import { appearanceThemeCopy } from '../appearance-theme-copy'
import { SETTING_IDS } from '../settings-manifest'
import { type SettingsSearchEntry, type SettingsSearchTarget, settingsSearchTargetQuery } from '../settings-search'

import type { AskEntry } from './ask-match'

export interface AskSetting extends AskEntry {
  /** Where the setting lives, for the link on its card. */
  href?: string
  /** For pages that are reached another way than by an address in Settings. */
  open?: () => void
}

const hrefOf = (target: SettingsSearchTarget): string => `${SETTINGS_ROUTE}?${settingsSearchTargetQuery(target)}`

/** The overview answers tips and tours with one switch, so they are one setting here too. */
const TOURS = `setting:${SETTING_IDS.appearance.tours}`

export function askEntries(found: readonly SettingsSearchEntry[]): AskSetting[] {
  return found
    .filter(entry => entry.id !== TOURS)
    .map(({ context, description, id, keywords, label, target }) => ({
      hint: description,
      href: hrefOf(target),
      id,
      name: label,
      page: context,
      words: keywords
    }))
}

/** Settings that have a control in the app but no row in the settings index: colors, motion and Wall-E. */
export function ownEntries(t: Translations, locale: string): AskSetting[] {
  const page = t.settings.sections.appearance
  const { accent, colorMode } = appearanceThemeCopy(locale)
  const theme = hrefOf({ setting: SETTING_IDS.appearance.theme, view: 'config:appearance' })
  const appearance = hrefOf({ view: 'config:appearance' })

  return [
    { hint: colorMode[1], href: theme, id: 'ask:color-mode', name: colorMode[0], page },
    { hint: accent[1], href: theme, id: 'ask:accent', name: accent[0], page },
    {
      hint: 'Follow Windows: Settings, Accessibility, Visual effects, Animation effects.',
      id: 'ask:animations',
      name: 'Animations',
      page: 'Windows'
    },
    {
      hint: t.settings.config.desktopReadAloudDesc,
      href: hrefOf({ subpage: 'conversation', view: 'config:voice' }),
      id: 'ask:read-aloud',
      name: t.settings.config.desktopReadAloudTitle,
      page: t.settings.sections.voice
    },
    { hint: 'The robot at the top right.', href: appearance, id: 'ask:companion', name: COMPANION_NAME, page },
    {
      hint: 'He strolls through the window while nothing runs.',
      href: appearance,
      id: 'ask:companion-walks',
      name: `${COMPANION_NAME} walks around`,
      page
    },
    {
      hint: 'How tall he stands.',
      href: appearance,
      id: 'ask:companion-size',
      name: `${COMPANION_NAME}’s size`,
      page
    },
    {
      hint: 'Now and then he says a word in a bubble. He never makes a sound.',
      href: appearance,
      id: 'ask:companion-talks',
      name: `${COMPANION_NAME} talks`,
      page
    },
    {
      hint: 'He sulks first when you are angry with him.',
      href: appearance,
      id: 'ask:companion-cheeky',
      name: `${COMPANION_NAME} is cheeky`,
      page
    }
  ]
}
