import './agent-orb.css'

import type { CSSProperties } from 'react'

import { cn } from '@/lib/utils'

import { useAgentLook } from './use-agent-look'

export interface AgentOrbProps {
  /** Agent/profile name its place, photo and colour are looked up by. */
  profile?: null | string
  /** Optional explicit color (hex/hsl or mask id) overriding `$profileColors`. */
  color?: null | string
  /** Optional explicit place (`placeIndex`) instead of the agent's own. */
  index?: number
  /** Upstream's inverted artwork. Kept for plugins; a place has no such side. */
  inverted?: boolean
  /** Optional synced `BotMeta.shape` (`orb:<index>`). */
  shape?: null | string
  /** Optional custom uploaded/generated image URL, shown instead of the place. */
  image?: null | string
  /** Optional owning connection: its appearance record wins over the bare (legacy) one. */
  connectionId?: null | string
  /** Edge in px; omit to let CSS class dimensions drive the size. */
  size?: number
  className?: string
}

/** The picture that stands for an agent: its place, or the photo the user gave it. */
export function AgentOrb({
  className,
  color,
  connectionId,
  image,
  index,
  inverted,
  profile,
  shape,
  size
}: AgentOrbProps) {
  const look = useAgentLook(profile, connectionId, {
    ...(color !== undefined ? { color } : {}),
    ...(image !== undefined ? { image } : {}),
    ...(index !== undefined ? { index } : {}),
    ...(inverted !== undefined ? { inverted } : {}),
    ...(shape !== undefined ? { shape } : {})
  })

  const style: CSSProperties | undefined = size ? { height: size, width: size } : undefined

  return (
    <span
      aria-hidden
      className={cn('portal-agent-orb', className)}
      data-avatar-index={look.image ? undefined : look.index}
      data-inverted={look.inverted && !look.image ? 'true' : undefined}
      data-place={look.image ? undefined : look.place.id}
      data-slot="agent-orb"
      style={style}
    >
      <img
        alt=""
        className={look.image ? 'portal-agent-orb-photo' : 'portal-agent-orb-place'}
        draggable={false}
        src={look.image ?? look.place.picture}
      />
    </span>
  )
}
