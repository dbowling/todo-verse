// K5 (VIEWS_SPEC.md §1.3/§1.10, KB16): computes a board drop's position -- the neighbours it landed
// between in the target column -- from the drag end event's geometry and the target column's DOM order.
// DOM-based (like `AppMain`'s own `.js-item` arrow-key navigation) rather than plumbing each column's
// item order through React props/context: `AppDndProvider` is the single place `resolveDrop` is called
// from, and it doesn't otherwise know which column's data it's looking at, or in what order.

import type { DragEndEvent } from '@dnd-kit/core';
import type { DropPosition } from './resolveDrop';
import type { DropTarget } from './types';

/** `KanbanColumn.tsx`'s own `data-testid="kanban-column-<id>"`, keyed by the `DropTarget` type each
 * column registers (Done's column id is `'done'` but its target is `{ type: 'logbook' }`, KB6). Only the
 * board's own targets are listed — the board never drops onto a project/Trash/tag. */
const BOARD_COLUMN_TEST_ID: Partial<Record<DropTarget['type'], string>> = {
  inbox: 'kanban-column-inbox',
  today: 'kanban-column-today',
  anytime: 'kanban-column-anytime',
  someday: 'kanban-column-someday',
  upcoming: 'kanban-column-upcoming',
  logbook: 'kanban-column-done'
};

/** The target column's card ids in DOM (== display) order, or `null` when `target` isn't a board column
 * or that column isn't currently rendered (e.g. a story/test without the real board mounted). `excludeIds`
 * drops any of the dragged items themselves that happen to already sit in the target column's DOM (a
 * multi-select drag spanning columns) so they can never be read back as their own neighbour. */
function boardColumnItemIds(target: DropTarget, excludeIds: readonly string[]): string[] | null {
  const testId = BOARD_COLUMN_TEST_ID[target.type];
  if (!testId) {
    return null;
  }
  const column = document.querySelector(`[data-testid="${testId}"]`);
  if (!column) {
    return null;
  }
  return Array.from(column.querySelectorAll<HTMLElement>('[data-item-id]'))
    .map(element => element.dataset.itemId)
    .filter((id): id is string => Boolean(id))
    .filter(id => !excludeIds.includes(id));
}

/**
 * `{ beforeId, afterId }` for a board-origin drag's end event, or `undefined` when `target` isn't a
 * board column (or it can't be found in the DOM) — the plain, unpositioned drop `resolveDrop` already
 * handles. An empty target column returns `{}` (no bounds: KB16 "dropping on a column's empty space
 * appends", which an absent `beforeId`/`afterId` already means to `moveToColumn`).
 */
export function computeBoardDropPosition(
  event: DragEndEvent,
  target: DropTarget,
  dragIds: readonly string[]
): DropPosition | undefined {
  const ids = boardColumnItemIds(target, dragIds);
  if (!ids) {
    return undefined;
  }
  if (ids.length === 0) {
    return {};
  }

  const overId = event.over ? String(event.over.id) : null;
  const overIndex = overId ? ids.indexOf(overId) : -1;

  if (overIndex === -1) {
    // Dropped on the column body itself, not a specific card: append at the end (KB16).
    return { afterId: ids[ids.length - 1] };
  }

  const overRect = event.over!.rect;
  const activeRect = event.active.rect.current.translated ?? event.active.rect.current.initial;
  const activeCenterY = activeRect ? activeRect.top + activeRect.height / 2 : overRect.top;
  const overCenterY = overRect.top + overRect.height / 2;

  if (activeCenterY < overCenterY) {
    // Above the hovered card's center: insert before it.
    return { beforeId: ids[overIndex], afterId: overIndex > 0 ? ids[overIndex - 1] : undefined };
  }

  // At or below the hovered card's center: insert after it.
  return {
    afterId: ids[overIndex],
    beforeId: overIndex < ids.length - 1 ? ids[overIndex + 1] : undefined
  };
}

export default computeBoardDropPosition;
