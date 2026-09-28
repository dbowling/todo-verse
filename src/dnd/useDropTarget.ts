import { useDroppable } from '@dnd-kit/core';
import clsx from 'clsx';
import { useAppDnd } from './AppDndProvider';
import type { DropTarget } from './types';

export interface UseDropTargetOptions {
  /** Disables the droppable outright, e.g. for "All"/"No Tag" tag-filter chips, which are never targets. */
  disabled?: boolean;
}

export interface UseDropTargetResult {
  setNodeRef: (element: HTMLElement | null) => void;
  isOver: boolean;
  /** `'is-drop-target'` while a drag hovers this element, plus `'is-drop-invalid'` when the current drag
   * would be rejected here (`AppDndContextValue.validity`) — `undefined` when neither applies, so it can
   * be passed straight to `clsx()`/spread into a class list. */
  dropClassName: string | undefined;
}

/**
 * `useDroppable` for one of the DnD targets in `src/dnd/types.ts`'s scheme (a sidebar nav link, a
 * sidebar project row, or a tag-filter chip). Disabled — so it never intercepts a drop — outside
 * `AppDndProvider` (a stand-alone story) and wherever `options.disabled` says so.
 */
export function useDropTarget(
  id: string,
  target: DropTarget,
  options: UseDropTargetOptions = {}
): UseDropTargetResult {
  const app = useAppDnd();

  const { setNodeRef, isOver } = useDroppable({
    id,
    data: { target },
    disabled: !app || options.disabled
  });

  const invalid = isOver && !!app && app.validity(target) === 'invalid';

  return {
    setNodeRef,
    isOver,
    dropClassName: clsx(isOver && 'is-drop-target', invalid && 'is-drop-invalid') || undefined
  };
}

export default useDropTarget;
