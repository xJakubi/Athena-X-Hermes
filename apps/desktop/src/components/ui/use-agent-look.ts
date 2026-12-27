import { useStore } from '@nanostores/react'

import { $agentPlaces } from '@/store/agent-places'
import {
  $portalAgentAvatars,
  $portalAgentPhotos,
  type ResolvedPortalAgentAvatar,
  resolvePortalAgentAvatar
} from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'

type Overrides = Parameters<typeof resolvePortalAgentAvatar>[3]

/** How an agent looks right now, and again whenever that changes. */
export function useAgentLook(
  profile: null | string | undefined,
  connectionId?: null | string,
  overrides?: Overrides
): ResolvedPortalAgentAvatar {
  // The lookup reads photos and places from their stores itself. The compiler sees only the arguments and would keep
  // the old answer when one of those two changes.
  'use no memo'

  const stored = useStore($portalAgentAvatars)
  const colors = useStore($profileColors)
  useStore($portalAgentPhotos)
  useStore($agentPlaces)

  return resolvePortalAgentAvatar(profile, stored, colors, overrides, connectionId)
}

/** The agent's colour as `#rrggbb`: its place's, or beside a photo the one picked in its settings. */
export function agentColor({ image, mask, place }: ResolvedPortalAgentAvatar): string {
  if (!image) {
    return place.color
  }

  // Upstream's blue is its brand's: too dark to be a light, and here the brand is ice.
  return mask.id === 'blue' ? '#6ea8ff' : mask.hue
}
