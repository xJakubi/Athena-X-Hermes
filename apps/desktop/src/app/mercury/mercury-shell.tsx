import './mercury.css'

import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'
import { $profileCard } from '@/store/profile-card'

import { PageUnlock } from './page-unlock'
import { strikePlates, tiltPlates } from './plates'
import { WindowSlit } from './window-slit'

/** What the whole window shares: struck plates, the slit it opens and closes through, and pages that unlock. */
export function MercuryShell() {
  const still = useAnimationsDisabled()
  const name = useStore($profileCard)?.name.trim().split(/\s+/)[0]?.toLowerCase()

  useEffect(() => strikePlates(document.documentElement), [])
  useEffect(() => (still ? undefined : tiltPlates()), [still])

  useEffect(() => {
    // The prompt in front of his own messages, as a console writes it.
    document.documentElement.style.setProperty('--console-prompt', JSON.stringify(`${name || 'you'} ›`))
  }, [name])

  return (
    <>
      <PageUnlock />
      <WindowSlit />
    </>
  )
}
