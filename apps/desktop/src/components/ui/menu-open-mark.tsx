import { useRootAttribute } from '@/lib/root-attribute'

/** Says on <html> that a menu is open while it is mounted, for style that reaches across the window. */
export function MenuOpenMark() {
  useRootAttribute('data-menu-open', true)

  return null
}
