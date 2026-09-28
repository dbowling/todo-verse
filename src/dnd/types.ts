// Drop-target id/data scheme shared by the sidebar, tag filter and list drag sources. See the plan's
// "Drop-target id/data scheme" table for how each draggable/droppable element in the DOM maps to these.

export type DropTarget =
  | { type: 'project'; projectId: string }
  | { type: 'inbox' | 'today' | 'anytime' | 'someday' | 'upcoming' | 'logbook' | 'trash' }
  | { type: 'tag'; tagId: string };

export interface DragSource {
  itemId: string;
  itemKind: 'task' | 'project';
  /** K4 (VIEWS_SPEC.md §1.3): `'board'` is a card dragged from `KanbanColumn` — sortable within its
   * column (reorder) and, like a sidebar project row, also a drop target for its own column (so a
   * cross-column drop landing on a card counts as a drop on that card's column). E3 (VIEWS_SPEC.md §2.6,
   * EM12): `'matrix'` is a card dragged from the Eisenhower matrix — sortable within its cell (reorder),
   * droppable onto the sidebar's targets like any other item, and onto another cell/the Unsorted tray, which
   * the matrix handles itself (its cells carry `matrixCell`, never a `target`). */
  origin: 'list' | 'sidebar' | 'board' | 'matrix';
}

/** The `data` payload dnd-kit's `useDraggable`/`useDroppable` carry on a drag/drop element. */
export interface DndData {
  source?: DragSource;
  target?: DropTarget;
  /** E3: an Eisenhower matrix cell (or the Unsorted tray) — a drop zone `EisenhowerMatrix` resolves
   * itself with a `useDndMonitor`. Deliberately not a `target`: `resolveDrop`/`executeDrop` never see it. */
  matrixCell?: string;
}
