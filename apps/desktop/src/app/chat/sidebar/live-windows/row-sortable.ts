import { useSortable } from '@dnd-kit/sortable'
import type { HTMLAttributes } from 'react'

import type { useSortableBindings } from '../reorderable-list'

type RowSortable = ReturnType<typeof useSortableBindings> & {
  /** For the row itself, without the windows under it. */
  rowRef: (row: HTMLElement | null) => void
}

/**
 * `useSortableBindings` for a row that can have windows under it. The whole item makes room for others, but only its
 * row is what he holds: measured with its windows, the item's middle is far below the mouse and lands a place too low.
 */
export function useRowSortable(id: string): RowSortable {
  const { attributes, isDragging, listeners, setDraggableNodeRef, setDroppableNodeRef, transform, transition } =
    useSortable({ id })

  const dragHandleProps: HTMLAttributes<HTMLElement> = { ...attributes, ...listeners }

  return {
    dragging: isDragging,
    dragHandleProps,
    ref: setDroppableNodeRef,
    reorderable: true,
    rowRef: setDraggableNodeRef,
    style: {
      transform: transform ? `translate3d(0px, ${transform.y}px, 0)` : undefined,
      transition: isDragging ? undefined : transition,
      willChange: isDragging ? 'transform' : undefined
    }
  }
}
