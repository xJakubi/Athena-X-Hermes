import './skill-strip.css'

import type { SessionSkill, SessionSkillsResult, SessionSkillState } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SearchField } from '@/components/ui/search-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Tip } from '@/components/ui/tooltip'
import { onGatewayEvent } from '@/contrib/events'
import {
  $draftSkills,
  fetchChatSkills,
  setChatSkills,
  setDraftSkills,
  type SkillChanges,
  withChanges
} from '@/store/chat-skills'
import { notifyError } from '@/store/notifications'
import { $gatewayState } from '@/store/session'

type Use = 'available' | 'off' | 'on'

const USES = [
  { id: 'off', label: 'Off' },
  { id: 'available', label: 'When useful' },
  { id: 'on', label: 'Always' }
] as const

const chosenUse = (skill: SessionSkill): Use =>
  skill.state === 'inherit' ? (skill.enabled ? 'available' : 'off') : skill.state

const isOn = (state: SessionSkillState | 'mixed') => state === 'on' || state === 'available' || state === 'mixed'

/** This chat's skills, and how to change them: saved on the chat, or kept with the draft until it is one. */
function useChatSkills(sessionId: null | string) {
  const connected = useStore($gatewayState) === 'open'
  const draft = useStore($draftSkills)
  const [loaded, setLoaded] = useState<{ sessionId: null | string; view: SessionSkillsResult } | null>(null)

  useEffect(() => {
    if (!connected) {
      return
    }

    let stale = false

    const load = () =>
      void fetchChatSkills(sessionId).then(
        view => !stale && view && setLoaded({ sessionId, view }),
        // An older backend has no per-chat skills: the strip stays away.
        () => !stale && setLoaded(null)
      )

    load()

    const stop = onGatewayEvent('session.skills.changed', event => {
      if (event.session_id === sessionId) {
        load()
      }
    })

    return () => {
      stale = true
      stop()
    }
  }, [connected, sessionId])

  const stored = loaded?.sessionId === sessionId ? loaded.view : null
  const view = stored && (sessionId ? stored : withChanges(stored, draft))

  const change = async (changes: SkillChanges) => {
    if (!sessionId) {
      setDraftSkills(changes)

      return
    }

    if (!stored) {
      return
    }

    setLoaded({ sessionId, view: withChanges(stored, { packs: {}, skills: {}, ...changes }) })

    try {
      setLoaded({ sessionId, view: await setChatSkills(sessionId, changes) })
    } catch (error) {
      setLoaded({ sessionId, view: stored })
      notifyError(error, 'That skill could not be changed.')
    }
  }

  return { change, view }
}

function SkillList({ onChange, view }: { onChange: (changes: SkillChanges) => void; view: SessionSkillsResult }) {
  const [query, setQuery] = useState('')
  const wanted = query.trim().toLowerCase()
  const skills = view.skills
    .filter(skill => !wanted || `${skill.name} ${skill.description}`.toLowerCase().includes(wanted))
    // Used by this chat first; the order holds still while the list is open because names break ties.
    .sort((a, b) => a.name.localeCompare(b.name))

  return (
    <>
      <SearchField onChange={setQuery} placeholder="Search skills" value={query} />
      <ul>
        {skills.map(skill => (
          <li key={skill.name}>
            <div>
              <b>{skill.name}</b>
              <span title={skill.description}>{skill.description}</span>
            </div>
            <SegmentedControl
              disabled={Boolean(skill.locked)}
              onChange={state => onChange({ skills: { [skill.name]: state } })}
              options={USES}
              sizing="content"
              value={chosenUse(skill)}
            />
          </li>
        ))}
        {!skills.length && <li className="skill-none">No skill matches that.</li>}
      </ul>
    </>
  )
}

/** Under the composer: a switch per skill pack, and every other skill behind one button. This chat only. */
export function SkillStrip({ sessionId }: { sessionId: null | string }) {
  const { change, view } = useChatSkills(sessionId)

  if (!view || (!view.packs.length && !view.skills.length)) {
    return null
  }

  const packed = new Set(view.packs.flatMap(pack => pack.skills))
  const single = view.skills.filter(skill => skill.state === 'on' && !packed.has(skill.name))

  return (
    <div aria-label="Skills in this chat" className="skill-strip" role="group">
      {view.packs.map(pack => (
        <Tip key={pack.slug} label={pack.description || `${pack.skills.length} skills, in this chat only`}>
          <button
            aria-checked={isOn(pack.state)}
            onClick={() => void change({ packs: { [pack.slug]: isOn(pack.state) ? 'off' : 'on' } })}
            role="switch"
            type="button"
          >
            {pack.name}
          </button>
        </Tip>
      ))}
      <AnimatePresence initial={false}>
        {single.map(skill => (
          <motion.span
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            initial={{ opacity: 0, scale: 0.8 }}
            key={skill.name}
            transition={{ damping: 20, stiffness: 320, type: 'spring' }}
          >
            <Tip label={skill.description}>
              <button
                aria-checked
                onClick={() => void change({ skills: { [skill.name]: skill.default_enabled ? 'inherit' : 'off' } })}
                role="switch"
                type="button"
              >
                {skill.name}
              </button>
            </Tip>
          </motion.span>
        ))}
      </AnimatePresence>
      <Popover>
        <PopoverTrigger className="skill-more">All skills</PopoverTrigger>
        <PopoverContent align="start" className="skill-panel" side="top">
          <SkillList onChange={changes => void change(changes)} view={view} />
        </PopoverContent>
      </Popover>
    </div>
  )
}
