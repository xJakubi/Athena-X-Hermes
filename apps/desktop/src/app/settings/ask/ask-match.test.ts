// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'

import { en } from '@/i18n/en'
import { Settings2 } from '@/lib/icons'

import { settingSearchTargets } from '../settings-manifest'
import { buildConfigSearchEntries, type SettingsSearchEntry } from '../settings-search'

import { askEntries, type AskSetting, ownEntries } from './ask-entries'
import { type AskMatch, askSettings, buildAskIndex, MAX_ANSWERS, typosBetween } from './ask-match'
import { WISHES } from './ask-wishes'

// The row for keeping the computer awake exists only where the app can do it.
window.hermesDesktop = { ...window.hermesDesktop, setKeepAwake: () => undefined } as typeof window.hermesDesktop

const manifest: SettingsSearchEntry[] = settingSearchTargets(en, true, 'en').map(({ id, view, ...entry }) => ({
  ...entry,
  context: view === 'notifications' ? 'Notifications' : view === 'config:appearance' ? 'Appearance' : 'Advanced',
  icon: Settings2,
  id: `setting:${id}`,
  target: { setting: id, view }
}))

const config = buildConfigSearchEntries(
  {
    'agent.max_turns': { type: 'number' },
    'approvals.mode': { options: ['manual', 'smart', 'off'], type: 'select' },
    'display.personality': { type: 'select' },
    'display.show_reasoning': { type: 'boolean' },
    'memory.memory_enabled': { type: 'boolean' },
    'security.redact_secrets': { type: 'boolean' },
    'terminal.timeout': { type: 'number' },
    'tts.edge.voice': { type: 'string' },
    'voice.auto_tts': { type: 'boolean' }
  },
  {
    agent: { max_turns: 90 },
    approvals: { mode: 'manual' },
    display: { personality: 'default', show_reasoning: true },
    memory: { memory_enabled: true },
    security: { redact_secrets: true },
    terminal: { timeout: 60 },
    tts: { edge: { voice: '' }, provider: 'edge' },
    voice: { auto_tts: false }
  } as never,
  {
    fieldDescriptions: en.settings.fieldDescriptions,
    fieldLabels: en.settings.fieldLabels,
    sections: en.settings.sections
  }
)

const page = (id: string, name: string, hint: string): AskSetting => ({
  hint,
  id: `page:${id}`,
  name,
  page: 'Settings'
})

const pages = [
  page('billing', 'Account & Plan', 'Your plan, payment and sign-in.'),
  page('usage', 'Usage', 'What your chats cost, by day and model.'),
  page('sessions', 'Chats & History', 'Archived chats and where new chats start.'),
  page('backup', 'Backup & Transfer', 'Save everything to a file, or move it to a new computer.'),
  page('models', 'Models & fallbacks', 'The model new chats start with, and what takes over when it fails.'),
  page('providers', 'Providers & Keys', 'The services your agent signs in to.'),
  page('keybinds', 'Keyboard Shortcuts', 'See and change every shortcut.'),
  page('gateway', 'Machines', 'The computers Hermes runs on.'),
  page('system', 'System', 'Health, logs and restart.'),
  page('about', 'About & Updates', 'Version, updates and uninstall.'),
  page('documentation', 'Documentation', 'Read the guides on the web.')
]

const index = buildAskIndex([...ownEntries(en, 'en'), ...askEntries([...manifest, ...config]), ...pages])
const ask = (query: string): AskMatch[] => askSettings(index, query)

/** What is asked, the setting that must come first, and the direction or value it asks for. */
type Phrase = readonly [query: string, id: string, wants?: null | string]

const PHRASES: readonly Phrase[] = [
  ['make the text bigger', 'setting:appearance.chat-text-scale', 'more'],
  ['text is too small', 'setting:appearance.chat-text-scale', 'more'],
  ['the letters are too big', 'setting:appearance.chat-text-scale', 'less'],
  ['I can’t read the text', 'setting:appearance.chat-text-scale', 'more'],
  ['smaller font size please', 'setting:appearance.chat-text-scale', 'less'],
  ['make everything bigger', 'setting:appearance.ui-scale', 'more'],
  ['zoom', 'setting:appearance.ui-scale', null],
  ['stop the sounds', 'setting:notifications.mute-sounds', 'off'],
  ['mute', 'setting:notifications.mute-sounds', 'off'],
  ['turn the sound back on', 'setting:notifications.mute-sounds', 'on'],
  ['no more noises', 'setting:notifications.mute-sounds', 'off'],
  ['it is too loud', 'setting:notifications.completion-sound-volume', 'less'],
  ['turn the volume up', 'setting:notifications.completion-sound-volume', 'more'],
  ['play a sound when a chat is done', 'setting:notifications.completion-sound', 'on'],
  ['shut up, Wall-E', 'ask:companion-talks', 'off'],
  ['too many popups', 'setting:notifications.enable-all', 'less'],
  ['make the sidebar smaller', 'setting:appearance.sidebar-style', 'less'],
  ['the lists are too cramped', 'setting:appearance.session-density', 'more'],
  ['let Wall-E sleep', 'ask:companion-walks', 'off'],
  ['don’t let wall e sleep', 'ask:companion-walks', 'on'],
  ['wake up walle', 'ask:companion-walks', 'more'],
  ['stop the robot walking around', 'ask:companion-walks', 'off'],
  ['hide Wall-E', 'ask:companion', 'off'],
  ['bring wall-e back', 'ask:companion', 'on'],
  ['make wall-e smaller', 'ask:companion-size', 'less'],
  ['Wall-E should not talk', 'ask:companion-talks', 'off'],
  ['which model do I use', 'page:models', null],
  ['dark mode', 'ask:color-mode', 'dark'],
  ['it is too bright', 'ask:color-mode', 'dark'],
  ['change the theme', 'setting:appearance.theme', null],
  ['green accent color', 'ask:accent', 'green'],
  ['turn off animations', 'ask:animations', 'off'],
  ['stop notifying me', 'setting:notifications.enable-all', 'off'],
  ['tell me when a chat is done', 'setting:notifications.kind-turn-done', 'on'],
  ['don’t let my computer sleep', 'setting:advanced.keep-awake', 'on'],
  ['keep the pc awake', 'setting:advanced.keep-awake', 'on'],
  ['make the chat wider', 'setting:appearance.reading-width', 'more'],
  ['hide the thinking', 'config-field:display.show_reasoning', 'off'],
  ['collapse thinking', 'setting:appearance.reasoning-collapsed', 'on'],
  ['hide code changes', 'setting:appearance.hide-code-diffs', 'off'],
  ['show me the prices of the models', 'setting:appearance.model-pricing', 'on'],
  ['open my last chat when I start', 'setting:appearance.resume-last-session', 'on'],
  ['no tips', 'setting:appearance.tips', 'off'],
  ['simple mode', 'setting:appearance.interface-mode', 'simple'],
  ['how much did I spend', 'page:usage', null],
  ['where do I put my api key', 'page:providers', null],
  ['keyboard shortcuts', 'page:keybinds', null],
  ['is there an update', 'page:about', null],
  ['make a backup', 'page:backup', null],
  ['ask me before running commands', 'config-field:approvals.mode', null],
  ['read answers aloud', 'ask:read-aloud', null]
]

const TYPOS: typeof PHRASES = [
  ['make the txet biger', 'setting:appearance.chat-text-scale', 'more'],
  ['stop the sonds', 'setting:notifications.mute-sounds', 'off'],
  ['trun off notifcations', 'setting:notifications.enable-all', 'off'],
  ['wich modle do i use', 'page:models', null],
  ['chnage the langauge', 'setting:appearance.language', null],
  ['dakr mode', 'ask:color-mode', 'dark']
]

/** The ten most common wishes in German. */
const GERMAN: typeof PHRASES = [
  ['mach die Schrift größer', 'setting:appearance.chat-text-scale', 'more'],
  ['Textgröße kleiner', 'setting:appearance.chat-text-scale', 'less'],
  ['Töne aus', 'setting:notifications.mute-sounds', 'off'],
  ['schalte die Geräusche ab', 'setting:notifications.mute-sounds', 'off'],
  ['Benachrichtigungen ausschalten', 'setting:notifications.enable-all', 'off'],
  ['Lautstärke leiser', 'setting:notifications.completion-sound-volume', 'less'],
  ['Dunkelmodus', 'ask:color-mode', 'dark'],
  ['lass Wall-E schlafen', 'ask:companion-walks', 'off'],
  ['welches Modell benutze ich', 'page:models', null],
  ['Sprache auf Deutsch', 'setting:appearance.language', 'de'],
  ['Animationen aus', 'ask:animations', 'off'],
  ['Farbe ändern', 'ask:accent', null],
  ['Tastenkürzel', 'page:keybinds', null]
]

const NOTHING = [
  '',
  '   ',
  '?!',
  'hello',
  'please',
  '42',
  'asdf qwer zxcv',
  'write me a poem about cats',
  'what is the weather in Berlin',
  'fix the shop page',
  'why is the build slow',
  'translate chapter four',
  'buy milk and eggs',
  'who won the match yesterday',
  'show me everything',
  'make it pretty',
  'add a dark mode to my website',
  'run the tests'
]

describe('asking for a setting', () => {
  it.each([...PHRASES, ...TYPOS, ...GERMAN].map(([query, id, wants]) => ({ id, query, wants })))(
    '“$query” finds $id',
    ({ id, query, wants }) => {
      const [best] = ask(query)

      expect(best?.id).toBe(id)

      if (wants !== undefined) {
        expect(best?.goal ?? best?.push ?? null).toBe(wants)
      }
    }
  )

  it.each(NOTHING)('“%s” finds nothing', query => {
    expect(ask(query)).toEqual([])
  })

  it('knows every wish it lists, so none points at a setting that was renamed', () => {
    const known = new Set(index.items.map(item => item.entry.id))
    // Only on machines that can do it.
    const elsewhere = ['setting:appearance.translucency']

    expect(WISHES.map(wish => wish.id).filter(id => !known.has(id) && !elsewhere.includes(id))).toEqual([])
  })

  it('answers with three settings at most, best first, and never twice the same', () => {
    for (const [query] of PHRASES) {
      const found = ask(query)

      expect(found.length).toBeLessThanOrEqual(MAX_ANSWERS)
      expect(new Set(found.map(match => match.id)).size).toBe(found.length)
      expect(found.map(match => match.score)).toEqual(found.map(match => match.score).sort((a, b) => b - a))
    }
  })

  it('offers both of Wall-E’s switches when he shall sleep', () => {
    expect(ask('let Wall-E sleep').map(match => match.id)).toEqual(['ask:companion-walks', 'ask:companion'])
  })

  it('finds settings without wishes of their own by name, search word or raw key', () => {
    expect(ask('redact secrets')[0]?.id).toBe('config-field:security.redact_secrets')
    expect(ask('tts.edge.voice')[0]?.id).toBe('config-field:tts.edge.voice')
    expect(ask('terminal timeout')[0]?.id).toBe('config-field:terminal.timeout')
    expect(ask('quiet when my phone is active').length).toBeLessThanOrEqual(MAX_ANSWERS)
  })

  it('gives a question one answer, not everything with the same word in it', () => {
    expect(ask('which model do I use').map(match => match.id)).toEqual(['page:models'])
    expect(ask('welches Modell benutze ich').map(match => match.id)).toEqual(['page:models'])
    expect(ask('model').length).toBeGreaterThan(1)
  })

  it('finds the setting before the word is finished', () => {
    expect(ask('notif')[0]?.id).toBe('setting:notifications.enable-all')
    expect(ask('make the tex')[0]?.id).toBe('setting:appearance.chat-text-scale')
    expect(ask('wall')[0]?.id).toBe('ask:companion')
  })

  it('turns the direction around for “too” and for a double no', () => {
    expect(ask('sounds too loud')[0]).toMatchObject({ push: 'less' })
    expect(ask('don’t hide the thinking')[0]).toMatchObject({ push: 'on' })
    expect(ask('not so big text')[0]).toMatchObject({ push: 'less' })
    expect(ask('too dark')[0]).toMatchObject({ goal: 'light' })
  })

  it('is fast enough to run on every key', () => {
    const start = performance.now()

    for (let round = 0; round < 20; round += 1) {
      PHRASES.forEach(([query]) => ask(query))
    }

    // Per question, on a machine that runs other tests at the same time.
    expect((performance.now() - start) / (20 * PHRASES.length)).toBeLessThan(8)
  })
})

describe('typosBetween', () => {
  it('counts a swapped pair of letters as one and gives up at the limit', () => {
    expect(typosBetween('sound', 'sound', 1)).toBe(0)
    expect(typosBetween('sonud', 'sound', 1)).toBe(1)
    expect(typosBetween('biger', 'bigger', 1)).toBe(1)
    expect(typosBetween('window', 'sound', 1)).toBe(2)
  })
})
