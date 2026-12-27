import { computed } from 'nanostores'

import { $imageJob } from '@/app/image-studio/images-store'
import { $attentionSessionIds, $workingSessionIds } from '@/store/session-states'
import { $subagentsBySession, activeSubagentCount } from '@/store/subagents'

/** Hermes works in some chat, or makes a picture. A chat that waits for an answer from the user does not count; agents
 *  still running after the reply do. */
export const $hermesWorks = computed(
  [$workingSessionIds, $attentionSessionIds, $subagentsBySession, $imageJob],
  (working, waiting, agents, picture) =>
    Boolean(picture) ||
    working.some(id => !waiting.includes(id)) ||
    Object.values(agents).some(list => activeSubagentCount(list) > 0)
)
