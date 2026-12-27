import { useEffect, useState } from 'react'

import { readDesktopFileText } from '@/lib/desktop-fs'
import type { SubagentWork } from '@/store/subagents'

const LINES = 60
const known = new Map<string, string>()

const isAbsolute = (path: string) => /^([a-z]:[\\/]|[\\/~])/i.test(path)

const linesOf = (text: string, from: number) =>
  text
    .split('\n')
    .slice(Math.max(0, from - 1))
    .map(line => line.trimEnd().slice(0, 120))
    .filter(Boolean)
    .slice(0, LINES)

/** The file someone is at work on: what is being written, or else the lines being read. Nothing when it cannot be
 *  read, as for a file on another machine. */
export function Peek({ cwd, file }: { cwd: null | string; file: SubagentWork }) {
  const path =
    isAbsolute(file.path) || !cwd ? file.path : `${cwd.replace(/[\\/]+$/, '')}/${file.path.replace(/^\.[\\/]/, '')}`

  const writing = file.text !== ''
  const [text, setText] = useState(() => file.text || known.get(path) || '')

  useEffect(() => {
    if (writing) {
      return
    }

    let gone = false

    readDesktopFileText(path).then(
      read => {
        if (!read.binary) {
          known.set(path, read.text)

          if (!gone) {
            setText(read.text)
          }
        }
      },
      () => undefined
    )

    return () => {
      gone = true
    }
  }, [path, writing])

  const lines = linesOf(text, writing ? 1 : file.line)

  return lines.length ? (
    <span aria-hidden className="live-peek" data-writing={writing ? '' : undefined}>
      <span style={{ animationDuration: `${Math.max(4, lines.length * 0.55)}s` }}>{lines.join('\n')}</span>
    </span>
  ) : null
}
