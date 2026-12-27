import type { Push } from './ask-words'

/** What the offered change is called on its button, and what is said when there is nothing left to change. */
export interface OfferWords {
  least?: string
  less?: string
  more?: string
  most?: string
  off?: string
  on?: string
}

export interface Saying {
  /** The words point the other way than the setting: letting the computer sleep means not keeping it awake. */
  flip?: boolean
  /** The value it asks for. */
  goal?: string
  /** The direction it means when nothing else in the sentence gives one. */
  push?: Push
  text: string
}

export interface Wish {
  /** Concepts that name a value: "dark" asks for the color mode `dark`. */
  goals?: Readonly<Record<string, string>>
  id: string
  /** What "too dark" asks for instead. */
  opposite?: Readonly<Record<string, string>>
  says: readonly (Saying | string)[]
  words?: OfferWords
}

const SIZE: OfferWords = {
  least: 'Already the smallest',
  less: 'Make it smaller',
  more: 'Make it bigger',
  most: 'Already the biggest'
}

const VISIBLE: OfferWords = { off: 'Hide it', on: 'Show it' }

/**
 * The common wishes in plain words, by the setting that grants them. Settings that are not listed here are still found
 * by their name, their search words and their description.
 */
export const WISHES: readonly Wish[] = [
  {
    id: 'setting:appearance.chat-text-scale',
    says: ['text size', 'chat text size', 'font size', 'text', 'size', { push: 'more', text: 'read text' }, 'read'],
    words: SIZE
  },
  {
    id: 'setting:appearance.ui-scale',
    says: ['everything size', 'app size', 'zoom', 'zoom everything', 'button size', 'menu size', 'size'],
    words: SIZE
  },
  {
    goals: { dark: 'dark', light: 'light', system: 'system' },
    id: 'ask:color-mode',
    opposite: { dark: 'light', light: 'dark' },
    says: ['dark mode', 'light mode', 'dark', 'light', 'color mode', 'dark theme', 'light theme', 'day night']
  },
  { id: 'setting:appearance.theme', says: ['theme', 'color theme', 'app theme'] },
  {
    goals: {
      blue: 'blue',
      cyan: 'cyan',
      green: 'green',
      orange: 'orange',
      pink: 'pink',
      red: 'red',
      violet: 'violet',
      yellow: 'yellow'
    },
    id: 'ask:accent',
    says: ['accent color', 'color', 'accent', 'highlight color', 'button color']
  },
  {
    id: 'setting:notifications.mute-sounds',
    says: ['sound', 'app sound', 'everything sound', 'click sound'],
    words: { off: 'Turn sounds off', on: 'Turn sounds on' }
  },
  {
    id: 'setting:notifications.completion-sound',
    says: ['sound done', 'chat done sound', 'done sound', 'sound'],
    words: { off: 'Play no sound', on: 'Play a sound' }
  },
  {
    id: 'setting:notifications.completion-sound-volume',
    says: ['volume', 'sound volume', 'volume done sound', 'notification volume', 'sound'],
    words: { least: 'Already silent', less: 'Make it quieter', more: 'Make it louder', most: 'Already the loudest' }
  },
  {
    id: 'setting:notifications.enable-all',
    says: ['notification', 'everything notification', 'app notification', { push: 'off', text: 'disturb' }],
    words: { off: 'Turn them off', on: 'Turn them on' }
  },
  {
    id: 'setting:notifications.kind-turn-done',
    says: [
      { push: 'on', text: 'tell chat done' },
      { push: 'on', text: 'know chat done' },
      { push: 'on', text: 'know done' },
      'notification done',
      'notification chat done'
    ]
  },
  {
    id: 'setting:notifications.kind-turn-error',
    says: [{ push: 'on', text: 'tell fail' }, 'notification fail', { push: 'on', text: 'know fail' }]
  },
  {
    id: 'setting:notifications.kind-approval',
    says: ['notification approval', { push: 'on', text: 'tell approval' }]
  },
  {
    id: 'ask:companion-walks',
    says: [
      { flip: true, push: 'off', text: 'walle sleep' },
      { push: 'off', text: 'walle calm' },
      { push: 'on', text: 'walle awake' },
      'walle walk',
      'walle around',
      'walle animation'
    ],
    words: { off: 'Let him rest', on: 'Let him walk' }
  },
  {
    id: 'ask:companion',
    says: [
      'walle',
      { push: 'off', text: 'walle away' },
      { push: 'off', text: 'walle rid' },
      { push: 'off', text: 'walle gone' },
      { flip: true, push: 'off', text: 'walle sleep' },
      { push: 'on', text: 'walle awake' }
    ],
    words: { off: 'Hide Wall-E', on: 'Show Wall-E' }
  },
  {
    goals: { size: '' },
    id: 'ask:companion-size',
    says: ['walle size'],
    words: {
      least: 'Already the smallest',
      less: 'Make him smaller',
      more: 'Make him bigger',
      most: 'Already the biggest'
    }
  },
  {
    id: 'ask:companion-talks',
    says: ['walle talk', 'walle sound'],
    words: { off: 'Let him be quiet', on: 'Let him talk' }
  },
  {
    id: 'ask:companion-cheeky',
    says: ['walle cheeky', 'walle sorry'],
    words: { off: 'Be nice at once', on: 'Let him sulk' }
  },
  {
    id: 'ask:animations',
    says: ['animation', 'app animation', 'everything animation', 'animation speed', 'everything walk']
  },
  {
    goals: { english: 'en', german: 'de' },
    id: 'setting:appearance.language',
    says: ['language', 'app language', 'german', 'english', 'translate app']
  },
  { id: 'page:models', says: ['model', 'model chat', 'ai model', 'default model'] },
  {
    id: 'page:providers',
    says: ['key', 'provider', 'provider key', 'sign in provider', 'connect provider', 'claude key', 'openai key']
  },
  { id: 'page:usage', says: ['usage', 'cost', 'usage cost', 'token usage', 'chat cost', 'usage left', 'cost month'] },
  { id: 'page:billing', says: ['billing', 'pay', 'account', 'sign out'] },
  { id: 'page:keybinds', says: ['keyboard'] },
  {
    id: 'page:backup',
    says: ['backup', 'export data', 'import data', 'backup data', 'move computer', 'new computer', 'transfer']
  },
  { id: 'page:sessions', says: ['archive chat', 'old chat', 'delete chat', 'chat history', 'deleted chat'] },
  { id: 'page:gateway', says: ['machine', 'connect machine', 'connect computer', 'other computer'] },
  { id: 'page:system', says: ['log', 'restart', 'restart app', 'system', 'health', 'broken', 'neu starten'] },
  { id: 'page:about', says: ['update', 'app update', 'new update', 'about app', 'latest update'] },
  { id: 'page:documentation', says: ['documentation', 'help', 'manual', 'hilfe', 'anleitung', 'docs'] },
  {
    id: 'setting:advanced.keep-awake',
    says: [
      { push: 'on', text: 'computer awake' },
      { flip: true, push: 'off', text: 'computer sleep' },
      { flip: true, push: 'off', text: 'computer shut' },
      'sleep'
    ],
    words: { off: 'Let it sleep', on: 'Keep it awake' }
  },
  {
    goals: { comfortable: 'comfortable', full: 'full' },
    id: 'setting:appearance.reading-width',
    says: ['chat width', 'width', 'read width', 'text width', 'message width'],
    words: {
      least: 'Already the narrowest',
      less: 'Make it narrower',
      more: 'Make it wider',
      most: 'Already full width'
    }
  },
  {
    id: 'setting:appearance.session-density',
    says: ['space', 'list space', 'row space', 'less space', 'row size'],
    words: { least: 'Already compact', less: 'Less space', more: 'More space', most: 'Already roomy' }
  },
  {
    id: 'setting:appearance.sidebar-style',
    says: ['sidebar', 'sidebar view', 'sidebar space', 'sidebar size'],
    words: {
      least: 'Already the tightest',
      less: 'Make it tighter',
      more: 'Make it roomier',
      most: 'Already the roomiest'
    }
  },
  {
    id: 'setting:appearance.edge-hover-reveal',
    says: ['sidebar hover', 'sidebar edge', 'sidebar mouse', 'sidebar itself'],
    words: { off: 'Turn it off', on: 'Turn it on' }
  },
  { id: 'setting:appearance.artwork', says: ['artwork', 'background artwork', 'background'], words: VISIBLE },
  { id: 'setting:appearance.intro-splash', says: ['welcome', 'welcome screen', 'empty chat', 'logo'], words: VISIBLE },
  { id: 'setting:appearance.tips', says: ['tip', 'app tip', 'learn'], words: { off: 'Hide tips', on: 'Show tips' } },
  {
    goals: { advanced: 'advanced', developer: 'advanced', simple: 'simple' },
    id: 'setting:appearance.interface-mode',
    says: ['simple mode', 'advanced mode', 'developer mode', 'simple', 'app mode', 'everything mode'],
    opposite: { advanced: 'simple', simple: 'advanced' }
  },
  {
    id: 'setting:appearance.model-pricing',
    says: ['model cost', 'token cost', 'cost model list'],
    words: { off: 'Hide prices', on: 'Show prices' }
  },
  {
    id: 'setting:appearance.resume-last-session',
    says: ['reopen chat', 'open last chat', 'last chat', 'reopen last chat'],
    words: { off: 'Start empty', on: 'Open the last chat' }
  },
  {
    id: 'setting:appearance.reasoning-collapsed',
    says: [
      { flip: true, push: 'off', text: 'thinking expand' },
      { push: 'on', text: 'thinking fold' },
      'thinking default'
    ],
    words: { off: 'Keep it open', on: 'Keep it folded' }
  },
  {
    id: 'config-field:display.show_reasoning',
    says: ['thinking', 'chat thinking'],
    words: { off: 'Hide thinking', on: 'Show thinking' }
  },
  {
    id: 'setting:appearance.hide-code-diffs',
    says: ['code diff', 'diff', 'file diff', 'edit diff'],
    words: { off: 'Hide code changes', on: 'Show code changes' }
  },
  {
    id: 'setting:appearance.hide-thread-timeline',
    says: ['timeline', 'chat timeline', 'chat bars'],
    words: { off: 'Hide the timeline', on: 'Show the timeline' }
  },
  { id: 'setting:appearance.reactions', says: ['emoji', 'message emoji', 'heart'] },
  {
    id: 'setting:appearance.embeds',
    says: ['link preview', 'video preview', 'youtube', 'preview'],
    words: { off: 'Turn previews off', on: 'Always show them' }
  },
  {
    id: 'setting:appearance.composer-autopredict',
    says: ['suggest', 'ghost text', 'suggest text', 'finish sentence', 'suggest message'],
    words: { off: 'No suggestions', on: 'Suggest while I type' }
  },
  {
    id: 'setting:appearance.user-bubble',
    says: ['bubble transparent', 'message transparent', 'message bubble', 'message color'],
    words: { least: 'Already solid', less: 'Make it more solid', more: 'Make it clearer', most: 'Already clear' }
  },
  {
    id: 'setting:appearance.translucency',
    says: ['app transparent', 'transparent', 'see desktop'],
    words: { least: 'Already solid', less: 'Make it more solid', more: 'Make it clearer', most: 'Already the clearest' }
  },
  { id: 'config-field:approvals.mode', says: ['approval', 'approval command', 'command run', 'approval run'] },
  {
    id: 'config-field:memory.memory_enabled',
    says: ['memory', 'remember', { flip: true, push: 'off', text: 'forget' }],
    words: { off: 'Remember nothing', on: 'Remember things' }
  },
  {
    id: 'ask:read-aloud',
    says: ['read answer', 'read reply aloud', 'aloud', 'talk answer', 'vorlesen'],
    words: { off: 'Stay silent', on: 'Read aloud' }
  }
]
