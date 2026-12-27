import { COMPOSER_AREAS, type ComposerMiddleware } from '@/app/chat/composer/contrib'
import { registry } from '@/contrib/registry'

import { overhear } from './companion-store'

/** He hears how a message is meant on its way out. It passes through unchanged. */
const listening: ComposerMiddleware = {
  handler: draft => {
    overhear(draft.userText ?? draft.text)

    return draft
  }
}

registry.register({ area: COMPOSER_AREAS.middleware, data: listening, id: 'studio.companion' })
