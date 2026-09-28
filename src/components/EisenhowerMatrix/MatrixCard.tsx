import { useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import clsx from 'clsx';
import { useDndContext } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Item, ThingsData } from '../../models/types';
import { useItemSelector, useThings } from '../../state';
import type { DndData } from '../../dnd';
import { KanbanCard } from '../KanbanBoard/KanbanCard';
import type { Importance } from './matrixModel';

export interface MatrixCardProps {
  item: Item;
  data: ThingsData;
  now: Date;
  importance: Importance;
  /** In the Unsorted tray: urgent items are marked, so ones waiting for triage stand out (VIEWS_SPEC.md
   * §2.3). */
  markUrgent: boolean;
  onOpenTask(item: Item): void;
}

// E3 (VIEWS_SPEC.md §2.6, EM12): the wrapper is also a `useSortable` node (`origin: 'matrix'`) in its
// cell's `SortableContext` — reorderable within the cell, draggable onto another cell (handled by
// `EisenhowerMatrix`'s monitor) or onto the sidebar's targets (`resolveDrop`, via `AppDndProvider`). It
// carries no `target`: the cells are drop zones the matrix resolves itself. Touch long-press comes from
// the shared sensors (`useSortableSensors`).
//
// E2: a matrix card is a `KanbanCard` (same visuals as the board) in a selectable wrapper, with the
// board's own click/⇧-click/⌘-click selection (K5, KB18) so the I/T/U/A/S/D move keys and the actions bar
// work on it. Cards carry no `.js-item`, for the reason `KanbanBoard.tsx` gives: `AppMain`'s own ↑/↓
// handling would otherwise double-handle the keys.
export function MatrixCard({
  item,
  data,
  now,
  importance,
  markUrgent,
  onOpenTask
}: MatrixCardProps) {
  const itemSelector = useItemSelector();
  const { setView } = useThings();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    data: {
      source: { itemId: item.id, itemKind: item.kind, origin: 'matrix' }
    } satisfies DndData
  });

  // See `BoardSortableCard`: defers collapsing a multi-selection to the matching click, so a drag can
  // start with the whole selection intact.
  const deferSelectOnlyRef = useRef(false);
  const dndContext = useDndContext();
  useEffect(() => {
    if (dndContext.active) {
      deferSelectOnlyRef.current = false;
    }
  }, [dndContext.active]);

  function handleMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    // `{...listeners}` is what lets dnd-kit's sensor start tracking this drag — its own `onMouseDown`
    // must still run, so this composes with it explicitly (see `BoardSortableCard`).
    listeners?.onMouseDown?.(event);
    if (event.shiftKey && itemSelector.hasItems) {
      itemSelector.select(item.id);
    } else if (event.metaKey) {
      itemSelector.toggle(item.id);
    } else if (itemSelector.isSelected(item.id) && itemSelector.items.length > 1) {
      deferSelectOnlyRef.current = true;
    } else {
      deferSelectOnlyRef.current = false;
      itemSelector.selectOnly(item.id);
    }
  }

  function handleClick() {
    if (deferSelectOnlyRef.current) {
      deferSelectOnlyRef.current = false;
      itemSelector.selectOnly(item.id);
    }
  }

  function handleDoubleClick() {
    itemSelector.selectOnly(item.id);
    if (item.kind === 'project') {
      setView({ project: item.id });
    } else {
      onOpenTask(item);
    }
  }

  const selected = itemSelector.isSelected(item.id);
  const committed = importance === 'committed';

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={clsx(
        'c-kanban-card-wrap',
        'c-matrix-card-wrap',
        selected && 'is-selected',
        isDragging && 'is-dragging'
      )}
      {...attributes}
      {...listeners}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
    >
      {(committed || markUrgent) && (
        <div className="c-matrix-card__flags">
          {committed && (
            <span className="c-matrix-card__flag c-matrix-card__flag--committed">Committed</span>
          )}
          {markUrgent && (
            <span className="c-matrix-card__flag c-matrix-card__flag--urgent">Urgent</span>
          )}
        </div>
      )}
      <KanbanCard item={item} data={data} now={now} />
    </div>
  );
}

export default MatrixCard;
