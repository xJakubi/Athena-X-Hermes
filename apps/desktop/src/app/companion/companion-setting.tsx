import { useStore } from '@nanostores/react'

import { ToggleRow } from '@/app/settings/primitives'

import { $companion, COMPANION_NAME, setCompanion } from './companion-store'

export function CompanionSetting() {
  const { shown } = useStore($companion)

  return (
    <ToggleRow
      checked={shown}
      description="The robot at the top right. Right-click him for his size, his walks and his manners."
      label={COMPANION_NAME}
      onChange={on => setCompanion({ shown: on })}
    />
  )
}
