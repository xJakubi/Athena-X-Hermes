import { EMOJI_FALLBACK, THAI_SANS_FALLBACK } from './font-stacks'
import type { DesktopTheme } from './types'

/** Black, silver and one cold light: the shell's own look. Dark only; its shape, type, artwork and
 *  grain live in app/studio/studio.css, keyed on this name. */
export const studioTheme: DesktopTheme = {
  name: 'studio',
  label: 'Studio',
  description: 'Black and silver with film grain and an ice light',
  colors: {
    background: '#070707',
    foreground: '#f4f4f5',
    card: '#0f0f11',
    cardForeground: '#f4f4f5',
    muted: '#161618',
    mutedForeground: '#a9a9b0',
    popover: '#131316',
    popoverForeground: '#f4f4f5',
    primary: '#6ea8ff',
    primaryForeground: '#05080f',
    secondary: '#1a1a1d',
    secondaryForeground: '#f4f4f5',
    accent: '#1d1d21',
    accentForeground: '#f4f4f5',
    border: '#26262a',
    input: '#3a3a40',
    ring: '#6ea8ff',
    destructive: '#ff7a7a',
    destructiveForeground: '#140404',
    sidebarBackground: '#0c0c0e',
    sidebarBorder: '#222226',
    userBubble: '#19191c',
    userBubbleBorder: '#2a2a2f'
  },
  typography: {
    fontMono: `"Geist Mono", "JetBrains Mono", ui-monospace, monospace, ${EMOJI_FALLBACK}`,
    fontSans: `"Geist", ${THAI_SANS_FALLBACK}, system-ui, sans-serif, ${EMOJI_FALLBACK}`,
    lineHeight: '1.5'
  }
}
