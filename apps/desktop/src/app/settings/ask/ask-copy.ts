export const ASK_COPY = {
  ask: 'What do you want to change?',
  clear: 'Clear',
  answers: 'Settings that fit',
  found: (names: readonly string[]) =>
    `${names.length} ${names.length === 1 ? 'setting' : 'settings'} found: ${names.join(', ')}`,
  hint: 'Say what you want. The right setting comes to you.',
  home: (name: string, page: string) => `Open ${name} in ${page}`,
  nothing: 'No setting fits that. Say it another way, or pick a page below.',
  open: 'Open'
}
