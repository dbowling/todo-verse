import { Fragment, useState } from 'react';
import { format, isTomorrow, isSameYear, differenceInCalendarDays } from 'date-fns';
import clsx from 'clsx';
import { useDndMonitor, type DragEndEvent, type DragOverEvent } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Item, ThingsData } from '../../models/types';
import { Icon, type IconName } from '../Icon';
import { useAppDnd, useDropTarget } from '../../dnd';
import type { DndData, DropTarget } from '../../dnd';
import { KanbanCard } from './KanbanCard';
import type { BoardColumnId } from './boardColumns';

export const COLUMN_META: Record<BoardColumnId, { label: string; icon: IconName }> = {
  inbox: { label: 'Inbox', icon: 'inbox' },
  today: { label: 'Today', icon: 'today' },
  upcoming: { label: 'Upcoming', icon: 'upcoming' },
  anytime: { label: 'Anytime', icon: 'anytime' },
  someday: { label: 'Someday', icon: 'someday' },
  done: { label: 'Done', icon: 'logbook' }
};

// KB13 (VIEWS_SPEC.md §1.1/§1.2): Anytime shows its first 25 cards, then a "Show N more" button that
// reveals the rest until you leave the board.
const ANYTIME_CAP = 25;

// K4 (collision.ts): every column's `SortableContext` id is `board-column:<id>` so the shared
// `appCollisionDetection` can tell a board card's own column apart from a foreign one it's hovering,
// without knowing anything about columns itself.
export function boardColumnContainerId(id: BoardColumnId): string {
  return `board-column:${id}`;
}

// KB6 (VIEWS_SPEC.md §1.3): "the board uses the sidebar's drop rules" — a column is the same
// `DropTarget` as its sidebar nav link, except Done, which is the Logbook drop.
function boardColumnTarget(id: BoardColumnId): DropTarget {
  return id === 'done' ? { type: 'logbook' } : { type: id };
}

// VIEWS_SPEC.md §1.2 notes: "a small date divider when the date changes ('Tomorrow', 'Wed 30',
// 'October 4'), like the Upcoming list's groups but per day" -- unlike `upcomingGroup`
// (`src/models/selectors.ts`), which groups the *list* by month. Not spec'd more precisely than the three
// examples, so this picks a reasonable rule: "Tomorrow" for tomorrow, a weekday for the next six days,
// and a bare month/day beyond that (plus the year, crossing into a different one) -- decided here rather
// than left ambiguous; worth the owner's review alongside the rest of this mockup.
function upcomingDayLabel(date: Date, now: Date): string {
  if (isTomorrow(date)) {
    return 'Tomorrow';
  }
  if (differenceInCalendarDays(date, now) <= 6) {
    return format(date, 'EEE d');
  }
  return format(date, isSameYear(date, now) ? 'MMMM d' : 'MMMM d, yyyy');
}

function dayKey(date: Date): string {
  return date.toDateString();
}

function sortableContainerIdOf(data: Record<string, unknown> | null | undefined): unknown {
  return (data?.sortable as { containerId?: unknown } | undefined)?.containerId;
}

/** The board column id a sortable container id encodes, or `null` for anything else — mirrors
 * `collision.ts`'s own `boardColumnIdOf` (kept local here to avoid a runtime dependency the other way,
 * `dnd` -> `components`). */
function boardColumnIdFromContainerId(containerId: unknown): BoardColumnId | null {
  if (typeof containerId !== 'string' || !containerId.startsWith('board-column:')) {
    return null;
  }
  return containerId.slice('board-column:'.length) as BoardColumnId;
}

interface ColumnDndMonitorProps {
  id: BoardColumnId;
  containerId: string;
  itemIds: string[];
  /** `false` for Done (VIEWS_SPEC.md §1.3: "Done not at all reorderable") — cards there stay draggable
   * (to move a processed item back out, reopening it) but the drop is never persisted as a reorder. */
  isReorderable: boolean;
  /** Upcoming only (VIEWS_SPEC.md §1.3): "reorders only among cards with the same date" — `null`
   * elsewhere, where every reorder within the column is allowed. */
  dayKeyOf: ((id: string) => string | null) | null;
  reorderItems(ids: string[]): void;
  /** Whether *any* droppable whose `target` is this column (the column body itself, or one of its
   * cards — VIEWS_SPEC.md §1.3: "onto a card ... counts as a drop on that card's column") is the
   * current cross-column hover, for the column-level `is-drop-target`/`is-drop-invalid` highlight
   * (`useDropTarget`'s own `isOver` only fires for an exact hit on the column body itself, which
   * `pointerWithin` often loses to a covered card). */
  onForeignOverChange(isOver: boolean): void;
}

// See `ItemsList.tsx`/`SidebarNav.tsx`'s own `ReorderMonitor` for why this lives in its own
// leaf component: `useDndMonitor` must be a descendant of the `DndContext` it monitors (`DndScope`,
// mounted by `KanbanBoard`), not an ancestor of it.
function ColumnDndMonitor({
  id,
  containerId,
  itemIds,
  isReorderable,
  dayKeyOf,
  reorderItems,
  onForeignOverChange
}: ColumnDndMonitorProps) {
  useDndMonitor({
    onDragOver(event: DragOverEvent) {
      const overData = event.over?.data.current as DndData | undefined;
      const overTarget = overData?.target;
      const isMyColumn = overTarget
        ? id === 'done'
          ? overTarget.type === 'logbook'
          : overTarget.type === id
        : false;
      if (!isMyColumn) {
        onForeignOverChange(false);
        return;
      }
      const activeSource = (event.active.data.current as DndData | undefined)?.source;
      const activeColumnId =
        activeSource?.origin === 'board'
          ? boardColumnIdFromContainerId(sortableContainerIdOf(event.active.data.current))
          : null;
      onForeignOverChange(activeColumnId !== id);
    },
    onDragEnd(event: DragEndEvent) {
      onForeignOverChange(false);

      if (sortableContainerIdOf(event.active.data.current) !== containerId) {
        return;
      }
      if (!isReorderable) {
        return;
      }

      const { active, over } = event;
      if (!over || active.id === over.id) {
        return;
      }

      const activeId = String(active.id);
      const overId = String(over.id);

      if (dayKeyOf && dayKeyOf(activeId) !== dayKeyOf(overId)) {
        // Different day groups: a plain array move would jumble Upcoming's date ordering, so this is a
        // no-op rather than a reorder (VIEWS_SPEC.md §1.3).
        return;
      }

      const oldIndex = itemIds.indexOf(activeId);
      const newIndex = itemIds.indexOf(overId);
      if (oldIndex === -1 || newIndex === -1) {
        return;
      }

      reorderItems(arrayMove(itemIds, oldIndex, newIndex));
    },
    onDragCancel() {
      onForeignOverChange(false);
    }
  });

  return null;
}

interface BoardSortableCardProps {
  item: Item;
  data: ThingsData;
  now: Date;
  target: DropTarget;
}

// K4: a card is both a sortable (drag-reorder within its column) and a drop target carrying its own
// column (so a cross-column drop landing on a card counts as a drop on that card's column) — the same
// dual role `SidebarNavProjectItem` plays for the sidebar's project list, generalized to every column.
function BoardSortableCard({ item, data, now, target }: BoardSortableCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    data: {
      source: { itemId: item.id, itemKind: item.kind, origin: 'board' },
      target
    } satisfies DndData
  });

  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={clsx('c-kanban-card-wrap', isDragging && 'is-dragging')}
      {...attributes}
      {...listeners}
    >
      <KanbanCard item={item} data={data} now={now} />
    </div>
  );
}

interface KanbanColumnProps {
  id: BoardColumnId;
  items: Item[];
  data: ThingsData;
  now: Date;
  /** Defaults to `useThings().actions.reorderItems` at the `KanbanBoard` level, mirroring
   * `ItemsList`/`SidebarNav`'s own `reorderItems` prop. */
  reorderItems(ids: string[]): void;
}

export function KanbanColumn({ id, items, data, now, reorderItems }: KanbanColumnProps) {
  const meta = COLUMN_META[id];
  const emptyText = id === 'inbox' ? 'Inbox Zero' : 'Nothing here';
  const app = useAppDnd();

  // KB13: local state, not persisted -- resets whenever this column (and so the board it belongs to)
  // unmounts, e.g. navigating away and back.
  const [showAllAnytime, setShowAllAnytime] = useState(false);
  const isCapped = id === 'anytime' && !showAllAnytime && items.length > ANYTIME_CAP;
  const visibleItems = isCapped ? items.slice(0, ANYTIME_CAP) : items;
  const hiddenCount = items.length - visibleItems.length;

  const target = boardColumnTarget(id);
  const containerId = boardColumnContainerId(id);
  const { setNodeRef, isOver: isColumnBodyOver } = useDropTarget(containerId, target);

  // A cross-column hover often lands on a *card* rather than the column body itself (`pointerWithin`
  // prefers the smaller, nested rect) — `useDropTarget`'s own `isOver` misses that, since a card isn't
  // the same droppable id as the column. `ColumnDndMonitor` below tracks the effective hover (column
  // body *or* one of its cards) instead, matching VIEWS_SPEC.md §1.3's "onto a card ... counts as a
  // drop on that card's column".
  const [isForeignOver, setIsForeignOver] = useState(false);
  const isOver = isColumnBodyOver || isForeignOver;
  const isInvalid = isOver && !!app && app.validity(target) === 'invalid';
  const dropClassName =
    clsx(isOver && 'is-drop-target', isInvalid && 'is-drop-invalid') || undefined;

  const visibleIds = visibleItems.map(item => item.id);
  const dayKeyOf =
    id === 'upcoming'
      ? (itemId: string) => {
          const item = visibleItems.find(candidate => candidate.id === itemId);
          return item?.upcomingAt ? dayKey(item.upcomingAt) : null;
        }
      : null;

  return (
    <div
      ref={setNodeRef}
      className={clsx(
        'c-kanban-column',
        `c-kanban-column--${id}`,
        id === 'done' && 'is-muted',
        dropClassName
      )}
      data-testid={`kanban-column-${id}`}
    >
      <div className="c-kanban-column__header">
        <Icon name={meta.icon} className={`c-icon c-icon--18 c-icon--${meta.icon}`} />
        <div className="c-kanban-column__title">{meta.label}</div>
        <div className="c-kanban-column__count">{items.length}</div>
      </div>

      <ColumnDndMonitor
        id={id}
        containerId={containerId}
        itemIds={visibleIds}
        isReorderable={id !== 'done'}
        dayKeyOf={dayKeyOf}
        onForeignOverChange={setIsForeignOver}
        reorderItems={reorderItems}
      />

      <SortableContext id={containerId} items={visibleIds} strategy={verticalListSortingStrategy}>
        <div className="c-kanban-column__body">
          {items.length === 0 ? (
            <div className="c-kanban-column__empty">{emptyText}</div>
          ) : id === 'upcoming' ? (
            <UpcomingCards items={visibleItems} data={data} now={now} target={target} />
          ) : (
            visibleItems.map(item => (
              <BoardSortableCard key={item.id} item={item} data={data} now={now} target={target} />
            ))
          )}

          {hiddenCount > 0 && (
            <button
              type="button"
              className="c-kanban-column__show-more"
              onClick={() => setShowAllAnytime(true)}
            >
              Show {hiddenCount} more
            </button>
          )}

          {id === 'done' && (
            <button type="button" className="c-kanban-column__show-logbook">
              Show Logbook
            </button>
          )}
        </div>
      </SortableContext>
    </div>
  );
}

function UpcomingCards({
  items,
  data,
  now,
  target
}: {
  items: Item[];
  data: ThingsData;
  now: Date;
  target: DropTarget;
}) {
  let lastKey: string | null = null;

  return (
    <>
      {items.map(item => {
        const date = item.upcomingAt;
        const key = date ? dayKey(date) : null;
        const showDivider = date !== null && key !== lastKey;
        lastKey = key;

        return (
          <Fragment key={item.id}>
            {showDivider && (
              <div className="c-kanban-column__day-divider">{upcomingDayLabel(date, now)}</div>
            )}
            <BoardSortableCard item={item} data={data} now={now} target={target} />
          </Fragment>
        );
      })}
    </>
  );
}

export default KanbanColumn;
