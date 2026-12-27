import { AnimatePresence, motion } from 'motion/react'
import type { CSSProperties, ReactNode } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'
import type { CardStackAction } from '@/components/ui/card-stack'
import { type AppNotification, holdNotification, releaseNotification } from '@/store/notifications'

/** More than this at once is a wall, not a notice. */
export const SLABS_SHOWN = 4
const THROWN_PX = 90

const ACTION: CardStackAction = { active: true, busy: false, depart: async action => action() }

interface NoticeSlabsProps {
  children: (notification: AppNotification, action: CardStackAction) => ReactNode
  notifications: readonly AppNotification[]
  onDismiss: (id: string) => void
}

/** Notices as plates of metal that slide in from the edge, with a line that runs out. Under the pointer it waits. */
export function NoticeSlabs({ children, notifications, onDismiss }: NoticeSlabsProps) {
  const still = useAnimationsDisabled()
  const away = still ? { opacity: 0 } : { opacity: 0.4, x: '112%' }

  return (
    <AnimatePresence initial={false} mode="popLayout">
      {notifications.map(notification => (
        <motion.div
          animate={{ opacity: 1, x: 0 }}
          className="notice-slab hermes-toast-surface pointer-events-auto"
          data-kind={notification.kind}
          drag={still ? false : 'x'}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={{ left: 0.04, right: 0.9 }}
          exit={{ ...away, transition: { duration: still ? 0 : 0.22, ease: 'easeIn' } }}
          initial={away}
          key={notification.id}
          layout={still ? false : 'position'}
          onDragEnd={(_, { offset, velocity }) => {
            if (offset.x > THROWN_PX || velocity.x > 600) {
              onDismiss(notification.id)
            }
          }}
          onPointerEnter={() => holdNotification(notification.id)}
          onPointerLeave={() => releaseNotification(notification.id)}
          transition={still ? { duration: 0 } : { damping: 21, stiffness: 210, type: 'spring' }}
        >
          {children(notification, ACTION)}
          {notification.durationMs ? (
            <i
              aria-hidden
              className="notice-slab-time"
              style={{ '--time': `${notification.durationMs}ms` } as CSSProperties}
            />
          ) : null}
        </motion.div>
      ))}
    </AnimatePresence>
  )
}
