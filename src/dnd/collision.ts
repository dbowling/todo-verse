// Custom `CollisionDetection` for the shared `AppDndProvider` `DndContext`. dnd-kit pitfalls
// this exists to avoid:
//  - `closestCenter` alone would let a dragged list row register a "hit" on a droppable in a totally
//    unrelated sortable container (e.g. the sidebar) just because it's the geometrically nearest
//    element, corrupting reorder. Restricting it to the active item's own sortable container id fixes
//    that ("closestCenter must not pick targets across lists").
//  - a sidebar project row is *both* a sortable (for reordering the sidebar) and a drop target (`{type:
//    'project', projectId}`, for list rows dropped onto it). When the thing being dragged is itself a
//    sidebar project, that project-drop-target reading must be suppressed — dragging one sidebar project
//    over another is a reorder, never a "move into project" — hence excluding `type: 'project'` targets
//    whenever the drag's `source.origin` is `'sidebar'`.
//  - K4: a board card is the same thing, generalized — sortable within its column *and* a drop target
//    carrying its own column (KanbanColumn.tsx), so a card dropped in another column counts as a drop on
//    that column (VIEWS_SPEC.md §1.3). Unlike the sidebar's single `project` target type, a card's target
//    varies by column, and a board card *can* legitimately land on a foreign column's target — so the
//    sidebar's blanket "exclude this target type" rule doesn't work here; only a hit on the *dragged
//    card's own column* (self-hit, whether on a sibling card or the column body itself) must fall through
//    to a plain reorder instead. `KanbanColumn.tsx` names each column's `SortableContext` id
//    `board-column:<id>` for exactly this — see `boardColumnIdOf`/`targetMatchesBoardColumn` below.
//  - E3: a matrix card is sortable within its cell and may also land on another cell or the Unsorted tray
//    (droppables carrying `matrixCell`, `EisenhowerMatrix.tsx` — never a `target`, since the matrix
//    resolves those drops itself). Sidebar targets still win when the pointer is over one; otherwise a
//    hit on a *foreign* cell wins, and only inside the card's own cell does it fall through to the
//    plain reorder. `matrix-cell:<id>` is each cell's `SortableContext` id, like `board-column:<id>`.
import {
  pointerWithin,
  closestCenter,
  type CollisionDetection,
  type DroppableContainer
} from '@dnd-kit/core';
import type { DndData, DropTarget } from './types';

function dataOf(container: DroppableContainer): DndData | undefined {
  return container.data.current as DndData | undefined;
}

function sortableContainerId(data: Record<string, unknown> | null | undefined): unknown {
  const sortable = data?.sortable as { containerId?: unknown } | undefined;
  return sortable?.containerId;
}

const BOARD_COLUMN_PREFIX = 'board-column:';
const MATRIX_CELL_PREFIX = 'matrix-cell:';

/** The matrix cell id encoded in a `matrix-cell:<id>` sortable container id, or `null` otherwise. */
function matrixCellIdOf(containerId: unknown): string | null {
  return typeof containerId === 'string' && containerId.startsWith(MATRIX_CELL_PREFIX)
    ? containerId.slice(MATRIX_CELL_PREFIX.length)
    : null;
}

/** The board column id encoded in a `board-column:<id>` sortable container id (`KanbanColumn.tsx`), or
 * `null` for anything else (a list's/the sidebar's own container ids never match this prefix). */
function boardColumnIdOf(containerId: unknown): string | null {
  return typeof containerId === 'string' && containerId.startsWith(BOARD_COLUMN_PREFIX)
    ? containerId.slice(BOARD_COLUMN_PREFIX.length)
    : null;
}

/** Whether `target` (a hovered droppable's `DndData.target`) is the same column as `columnId` — Done's
 * column id is `'done'` but its `DropTarget` is `{ type: 'logbook' }` (KB6: "Done behaves like Logbook"),
 * every other column's id matches its `DropTarget['type']` directly. */
function targetMatchesBoardColumn(target: DropTarget, columnId: string): boolean {
  return columnId === 'done' ? target.type === 'logbook' : target.type === columnId;
}

/** `closestCenter`, but restricted to droppables sharing the active item's own `sortable.containerId` —
 * the fallback half of `appCollisionDetection` below, factored out so `DndScope`'s stand-alone
 * `DndContext` (no app-level target droppables to speak of, just plain reordering) can use the same
 * "don't pick a target across lists" restriction. Without it, a board's stand-alone story — several
 * `SortableContext`s (one per column) all mounted at once, unlike `ItemsList`/`SidebarNav`'s single
 * list — lets a plain, unrestricted `closestCenter` pick the geometrically nearest droppable from *any*
 * column instead of the dragged card's own. Returns no collisions for a non-sortable drag (no
 * `containerId` at all) or an empty column (never — every column always has itself as a droppable, but
 * kept for parity with `appCollisionDetection`'s own guard).
 */
export const restrictedClosestCenter: CollisionDetection = args => {
  const { active, droppableContainers } = args;
  const activeContainerId = sortableContainerId(active.data.current);
  if (activeContainerId === undefined) {
    return [];
  }

  const sameContainer = droppableContainers.filter(
    container => sortableContainerId(container.data.current) === activeContainerId
  );
  if (sameContainer.length === 0) {
    return [];
  }

  return closestCenter({ ...args, droppableContainers: sameContainer });
};

export const appCollisionDetection: CollisionDetection = args => {
  const { active, droppableContainers } = args;
  const source = (active.data.current as DndData | undefined)?.source;
  const activeBoardColumnId =
    source?.origin === 'board' ? boardColumnIdOf(sortableContainerId(active.data.current)) : null;

  const targetContainers = droppableContainers.filter(container => {
    const data = dataOf(container);
    if (!data?.target) {
      return false;
    }
    if (source?.origin === 'sidebar' && data.target.type === 'project') {
      return false;
    }
    if (activeBoardColumnId && targetMatchesBoardColumn(data.target, activeBoardColumnId)) {
      return false;
    }
    return true;
  });

  const targetHits = pointerWithin({ ...args, droppableContainers: targetContainers });
  if (targetHits.length > 0) {
    return targetHits;
  }

  if (source?.origin === 'matrix') {
    const activeCell = matrixCellIdOf(sortableContainerId(active.data.current));
    const foreignCells = droppableContainers.filter(container => {
      const cell = dataOf(container)?.matrixCell;
      return cell !== undefined && cell !== activeCell;
    });
    const cellHits = pointerWithin({ ...args, droppableContainers: foreignCells });
    if (cellHits.length > 0) {
      return cellHits;
    }
  }

  return restrictedClosestCenter(args);
};

export default appCollisionDetection;
