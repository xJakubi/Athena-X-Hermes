import { useStore } from '@nanostores/react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'
import { $profileCard, loadProfileCard } from '@/store/profile-card'
import { $gatewayState } from '@/store/session'
import { $attentionSessionIds, $workingSessionIds } from '@/store/session-states'

import { Decoded } from '../live-stage/decoded'
import { LivingDrop } from '../mercury/living-drop'

const partOfDay = (hour: number) => (hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening')

const counted = (count: number, one: string, many: string) =>
  count ? `${count === 1 ? 'One chat' : `${count} chats`} ${count === 1 ? one : many}` : ''

/** What is going on elsewhere, or nothing: the line is only there when it is news. */
export function elsewhere(working: number, asking: number): string {
  return [
    counted(working, 'is working', 'are working'),
    counted(asking, 'needs an answer from you', 'need an answer from you')
  ]
    .filter(Boolean)
    .map(line => `${line}.`)
    .join(' ')
}

function Welcome() {
  const still = useAnimationsDisabled()
  const connected = useStore($gatewayState) === 'open'
  const name = useStore($profileCard)?.name.trim()
  const working = useStore($workingSessionIds).length
  const asking = useStore($attentionSessionIds).length
  const greeting = `Good ${partOfDay(new Date().getHours())}${name ? `, ${name}` : ''}`

  useEffect(() => {
    // Only for the name in the greeting: without it the line still reads.
    if (connected && !$profileCard.get()) {
      loadProfileCard().catch(() => undefined)
    }
  }, [connected])

  return (
    <motion.div
      animate={{ opacity: 1, scale: 1 }}
      className="studio-welcome"
      exit={{ opacity: 0, scale: 1.06, transition: { duration: 0.35 } }}
      initial={still ? false : { opacity: 0, scale: 0.94 }}
      key="welcome"
      transition={{ damping: 24, stiffness: 90, type: 'spring' }}
    >
      <LivingDrop />
      <h2>
        <Decoded still={still} text={greeting} />
      </h2>
      <p>{elsewhere(working, asking)}</p>
    </motion.div>
  )
}

/** What an empty chat shows until its first message: a living drop of metal over one line of type. */
export function StudioWelcome({ show }: { show: boolean }) {
  return <AnimatePresence>{show && <Welcome />}</AnimatePresence>
}
