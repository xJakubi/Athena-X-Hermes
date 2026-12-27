import { AGENT_PLACES, isPlaceIndex, placeIndex } from '@/lib/agent-places'

import { AgentOrb } from './agent-orb'
import { useAgentLook } from './use-agent-look'

export interface AgentOrbPickerProps {
  /** The place picked so far; anything else means the one the agent was given. */
  index?: number
  /** Whose place is marked while none is picked. */
  profile?: null | string
  connectionId?: null | string
  /** Label of the group (a11y). */
  artworkLabel?: string
  onIndex: (index: number) => void
}

/** All places, to pick another one for an agent. */
export function AgentOrbPicker({
  artworkLabel = 'Agent picture',
  connectionId,
  index,
  onIndex,
  profile
}: AgentOrbPickerProps) {
  const look = useAgentLook(profile, connectionId)
  const current = isPlaceIndex(index) ? index : placeIndex(look.place.id)

  return (
    <div className="portal-orb-picker" data-slot="agent-orb-picker">
      <div aria-label={artworkLabel} className="portal-orb-grid" role="group">
        {AGENT_PLACES.map(({ id, name }) => (
          <button
            aria-label={name}
            aria-pressed={placeIndex(id) === current}
            className="portal-orb-grid-item"
            key={id}
            onClick={() => onIndex(placeIndex(id))}
            type="button"
          >
            <AgentOrb image={null} index={placeIndex(id)} />
          </button>
        ))}
      </div>
    </div>
  )
}
