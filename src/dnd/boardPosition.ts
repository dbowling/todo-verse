// K5 (VIEWS_SPEC.md §1.3/§1.10, KB16): computes a board drop's position -- the neighbours it landed
// between in the target column -- from the drag end event's geometry and the target column's DOM order.
// DOM-based (like `AppMain`'s own `.js-item` arrow-key navigation) rather than plumbing each column's
// item order through React props/context: `AppDndProvider` is the single place `resolveDrop` is called
// from, and it doesn't otherwise know which column's data it's looking at, or in what order.

import type { DragEndEvent } from '@dnd-kit/core';
import type { Item } from '../models/types';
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
  event: Pick<DragEndEvent, 'active' | 'over'>,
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

/** The board column id (`KanbanColumn`'s `BoardColumnId`) a board `DropTarget` renders in, or `null` for
 * a target that isn't a board column. */
export function boardColumnIdOfTarget(target: DropTarget): string | null {
  const testId = BOARD_COLUMN_TEST_ID[target.type];
  return testId ? testId.slice('kanban-column-'.length) : null;
}

/** K5 (KB16): where the drag currently hovering a board column would land, for the insertion line. */
export interface BoardDropSlot {
  columnId: string;
  position: DropPosition;
}

export function sameBoardDropSlot(a: BoardDropSlot | null, b: BoardDropSlot | null): boolean {
  if (a === b) {
    return true;
  }
  return (
    !!a &&
    !!b &&
    a.columnId === b.columnId &&
    a.position.beforeId === b.position.beforeId &&
    a.position.afterId === b.position.afterId
  );
}

/** Whether an Upcoming drop honours `position` (DATA_MODEL.md §3.3): Upcoming sorts by date first, so a
 * position only holds among cards of the dropped item's own day. A single dragged item that already has an
 * `upcomingAt` keeps it as the date picker's preselection; the slot counts when one of its neighbours is
 * on that same day. Anything else (no kept date, several items) leaves placement to the date picker. */
export function upcomingHonoursPosition(
  position: DropPosition,
  draggedItems: readonly Item[],
  lookup: (id: string) => Item | undefined
): boolean {
  if (draggedItems.length !== 1 || !draggedItems[0].upcomingAt) {
    return false;
  }
  const day = draggedItems[0].upcomingAt.toDateString();
  return [position.beforeId, position.afterId].some(
    id => id !== undefined && lookup(id)?.upcomingAt?.toDateString() === day
  );
}

/** Y offset (px, in the column body's scrollable content space) of the insertion line: the middle of the
 * gap between the two neighbours, half a gap above the first card or below the last, or `emptyTop` in an
 * empty column. */
export function insertionLineTop(
  beforeTop: number | undefined,
  afterBottom: number | undefined,
  emptyTop: number,
  gap = 8
): number {
  if (beforeTop !== undefined && afterBottom !== undefined) {
    return (beforeTop + afterBottom) / 2;
  }
  if (beforeTop !== undefined) {
    return beforeTop - gap / 2;
  }
  if (afterBottom !== undefined) {
    return afterBottom + gap / 2;
  }
  return emptyTop;
}

export default computeBoardDropPosition;
