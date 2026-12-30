/**
 * The favicon of the browser-hosted Desktop (Webapp): the avatar of the agent whose chat is on
 * screen, so tabs held open on different agents can be told apart.
 *
 * Like the chat's agent chip it needs a second agent to be worth saying, and like every avatar it
 * belongs to the redesign; otherwise the tab keeps the Hermes icon.
 */

import { computed } from 'nanostores'

import { chatAgentCount } from '@/lib/chat-agent-identity'
import { hostHas } from '@/lib/host-capabilities'

import { $agentPlaces } from './agent-places'
import { setTabIcon } from './browser-tab-attention'
import { $browserTabAgent } from './browser-tab-title'
import { $fleetRoster } from './fleet-roster'
import {
  $portalAgentAvatars,
  $portalAgentPhotos,
  type ResolvedPortalAgentAvatar,
  resolvePortalAgentAvatar
} from './portal-agent-avatar'
import { $profileColors, $profiles } from './profile'
import { $portalShell } from './shell-variant'

const ICON_SIZE = 64

const $tabAvatar = computed(
  [
    $portalShell,
    $profiles,
    $fleetRoster,
    $browserTabAgent,
    $portalAgentAvatars,
    $profileColors,
    // Read inside `resolvePortalAgentAvatar`.
    $portalAgentPhotos,
    $agentPlaces
  ],
  (portal, profiles, roster, agent, avatars, colors) =>
    portal && chatAgentCount(profiles, roster) > 1
      ? resolvePortalAgentAvatar(agent.profile, avatars, colors, undefined, agent.connectionId)
      : null
)

/** `AgentOrb` on a canvas: the middle square of the agent's place or photo. */
function drawAvatar(source: HTMLImageElement): null | string {
  const canvas = document.createElement('canvas')

  canvas.width = canvas.height = ICON_SIZE
  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  const { naturalHeight: height, naturalWidth: width } = source
  const edge = Math.min(width, height)

  context.drawImage(source, (width - edge) / 2, (height - edge) / 2, edge, edge, 0, 0, ICON_SIZE, ICON_SIZE)

  return canvas.toDataURL('image/png')
}

/** Keep the favicon on the focused agent. A no-op outside a browser host; returns the unsubscribe. */
export function installBrowserTabIcon(): () => void {
  if (!hostHas('tabTitleStatus')) {
    return () => {}
  }

  const hermesIcon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.href

  if (!hermesIcon) {
    return () => {}
  }

  let wanted: null | ResolvedPortalAgentAvatar = null

  const unsub = $tabAvatar.subscribe(avatar => {
    // The session list behind the focused agent changes far more often than its avatar does.
    if (
      avatar?.image === wanted?.image &&
      avatar?.place === wanted?.place
    ) {
      return
    }

    wanted = avatar

    if (!avatar) {
      setTabIcon(hermesIcon)

      return
    }

    const image = new Image()

    // Only the latest agent's artwork may land, however the loads finish.
    image.onload = () => {
      if (wanted !== avatar) {
        return
      }

      setTabIcon(drawAvatar(image) ?? hermesIcon)
    }
    image.onerror = () => wanted === avatar && setTabIcon(hermesIcon)
    image.src = avatar.image ?? avatar.place.picture
  })

  return () => {
    unsub()
    wanted = null
  }
}
