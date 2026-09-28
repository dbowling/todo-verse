import { useId, useState, type ReactNode } from 'react';
import {
  useDndMonitor,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import { AnimatePresence, m, useIsPresent } from 'motion/react';
import type { Item } from '../../models/types';
import { useItemSelector, useTaskEditor, useThings } from '../../state';
import { collapse } from '../../motion';
import { DndScope } from '../../dnd';
import type { DndData, DragSource } from '../../dnd';
import { ItemsProject } from '../ItemsProject';
import { ItemsTask } from '../ItemsTask';
import { planReorder } from './reorder';

// Ports `../app/components/items-list.js` + `../app/templates/components/items-list.hbs`.
//
// `{{#sortable-group onChange=(route-action "reorderItems")}}` + `{{#sortable-item class=(if
// (is-selected item) 'is-selected') ... handle=(if (eq @isSortable false) ".does-not-exist"
// ".is-sortable")}}` (`ember-sortable`) become `@dnd-kit/core`'s `DndContext` + `@dnd-kit/sortable`'s
// `SortableContext`, matching the pattern established by `SidebarNav`/`SubtasksList` (sensors come from
// `useSortableSensors()`, `MOBILE_SPEC.md` §5.4). Unlike those, `items-task`/`items-project`'s CSS
// (`item.css`'s `.is-selected & { background }` / `.is-selected + .is-selected &`) targets the
// *wrapper* the `{{#sortable-item}}` block puts around each row, not the row itself — so `SortableItem`
// below reinstates that wrapper `<div>`, carrying `useSortable`'s attributes/listeners/transform and
// the `is-selected`/`is-dragging` classes (`sortable-item.css`'s `.sortable-item.is-dragging`) that
// `ember-sortable`'s `sortable-item` mixin puts on it (`classNames: ['sortable-item'],
// classNameBindings: ['isDragging', ...]`). `ItemsTask`/`ItemsProject` keep their own root classes
// (`c-item`, `is-selected`, etc.) exactly as the `.hbs` `classNameBindings` specify — only the drag
// wiring moved up to the wrapper.
// `animated-container`/`animated-each` (`ember-animated`) are ported with `motion`'s `AnimatePresence`
// (UX_IMPROVEMENTS.md, M1) instead of being dropped outright: rows animate out on completion, deletion,
// scheduling, moving and tag-filter/multi-select changes, and in when a new row is added. Each view
// mounts its own `ItemsList`, so switching views mounts a fresh `AnimatePresence`; `initial={false}`
// keeps that first render from playing an enter animation for every row already in the new view.
// `@items` is expected pre-sorted by the caller (the `.hbs` call sites do `sort-by "order"` before
// handing items to `items-list`), so this component renders them in the given order.
//
// Sidebar/tag drop targets: the `DndContext` this component used to own moved up to
// `AppDndProvider`, shared by every list/sidebar/tag-filter drop target in the app, so a row dragged out
// of this list can be dropped on a sidebar project, a nav link or a tag chip. `DndScope` keeps this
// component working unchanged in its own story (no `AppDndProvider` ancestor) by supplying a local
// `DndContext` there instead. Reordering (previously a plain `onDragEnd` prop on this component's own
// `DndContext`) is now done via `useDndMonitor` in `ReorderMonitor` below, filtered to *this* list's own
// `SortableContext` id — the shared `DndContext` broadcasts every list's/sidebar's drag events to every
// mounted monitor, so each one has to ignore drags that aren't its own.

interface SortableItemProps {
  id: string;
  source: DragSource;
  disabled: { draggable: boolean; droppable: boolean };
  selected: boolean;
  children: ReactNode;
}

// Ports `ember-sortable`'s `{{#sortable-item}}` wrapper element itself. Stays the direct,
// sibling-adjacent element `AnimatePresence` tracks (UX_IMPROVEMENTS.md Principle 5): dnd-kit's
// `transform`/`transition` stay on this wrapper (never animated by `motion`, Principle 4), and an
// inner `m.div` (the `collapse` preset) animates only `height`/`opacity` around `children`.
function SortableItem({ id, source, disabled, selected, children }: SortableItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    data: { source } satisfies DndData,
    disabled
  });
  // Exits are deferred by `AnimatePresence` until the exit animation finishes, so `useIsPresent`
  // tells an exiting row apart from a mounted one: it must not be interactive, navigable, or
  // reachable by arrow-key selection while it animates out.
  const isPresent = useIsPresent();

  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={clsx('sortable-item', selected && 'is-selected', isDragging && 'is-dragging')}
      data-exiting={isPresent ? undefined : true}
      {...(isPresent ? attributes : null)}
      {...(isPresent ? listeners : null)}
    >
      <m.div
        initial="initial"
        animate="animate"
        exit="exit"
        variants={collapse}
        style={{ pointerEvents: isPresent ? undefined : 'none' }}
      >
        {children}
      </m.div>
    </div>
  );
}

interface ReorderMonitorProps {
  itemIds: string[];
  /** Group of each item id, when the list keeps drags inside groups (see `ItemsListProps.groupOf`). */
  groupIds?: Map<string, unknown>;
  isSortable: boolean;
  containerId: string;
  reorderItems(ids: string[]): void;
  onTouchDraggingChange(dragging: boolean): void;
}

function isTouchDragEvent(event: DragStartEvent | DragEndEvent | DragCancelEvent) {
  return event.activatorEvent.type === 'touchstart';
}

function sortableContainerIdOf(data: Record<string, unknown> | null | undefined): unknown {
  return (data?.sortable as { containerId?: unknown } | undefined)?.containerId;
}

// `useDndMonitor` must be called from a descendant of the `DndContext` it's monitoring (`DndScope`
// provides that, whether it's the shared `AppDndProvider` one or its own stand-alone fallback) — it
// can't be called directly in `ItemsList` itself, which sits *above* `DndScope` in the tree. This
// component exists only to host that hook; it renders nothing.
function ReorderMonitor({
  itemIds,
  groupIds,
  isSortable,
  containerId,
  reorderItems,
  onTouchDraggingChange
}: ReorderMonitorProps) {
  useDndMonitor({
    onDragStart(event) {
      if (sortableContainerIdOf(event.active.data.current) !== containerId) {
        return;
      }
      if (isTouchDragEvent(event)) {
        onTouchDraggingChange(true);
      }
    },
    onDragEnd(event) {
      if (sortableContainerIdOf(event.active.data.current) !== containerId) {
        return;
      }
      onTouchDraggingChange(false);

      if (!isSortable) {
        return;
      }

      const { active, over } = event;
      if (!over || active.id === over.id) {
        return;
      }

      // E5: a drop across a group boundary is refused; inside a group only its ids are reordered.
      const reordered = planReorder(itemIds, String(active.id), String(over.id), groupIds);
      if (reordered) {
        reorderItems(reordered);
      }
    },
    onDragCancel(event) {
      if (sortableContainerIdOf(event.active.data.current) !== containerId) {
        return;
      }
      onTouchDraggingChange(false);
    }
  });

  return null;
}

export interface ItemsListProps {
  items: Item[];
  /** `@isSortable` — `false` disables drag-and-drop entirely (e.g. the read-only upcoming/logbook
   * sub-lists in `project.hbs`). Defaults to `true`. Rows are still draggable to app-level drop targets
   * (sidebar projects, nav links, tag chips) even when `false` — only reordering within the list itself
   * is disabled. */
  isSortable?: boolean;
  /** E5 (VIEWS_SPEC.md §2.5, DATA_MODEL §3.3): keeps a drag inside its group. Rows in different groups
   * can't be dropped among each other (the drop is refused) and a reorder only involves the dragged
   * row's own group. Today and project views group committed vs. not. Omitted: one group. */
  groupOf?(item: Item): unknown;
  /** `@selectBetween` — the `app-main` "select between" action, forwarded to every `items-task`/`items-project`. */
  selectBetween?(element: HTMLElement): void;
}

export function ItemsList({ items, isSortable = true, groupOf, selectBetween }: ItemsListProps) {
  const { actions } = useThings();
  const itemSelector = useItemSelector();
  const taskEditor = useTaskEditor();

  const containerId = useId();
  // `MOBILE_SPEC.md` §5.4: during a touch drag the list gets `touch-action: none` so the page doesn't
  // scroll while dragging.
  const [isTouchDragging, setIsTouchDragging] = useState(false);

  const itemIds = items.map(item => item.id);
  const groupIds = groupOf ? new Map(items.map(item => [item.id, groupOf(item)])) : undefined;

  return (
    <DndScope>
      <ReorderMonitor
        itemIds={itemIds}
        groupIds={groupIds}
        isSortable={isSortable}
        containerId={containerId}
        reorderItems={actions.reorderItems}
        onTouchDraggingChange={setIsTouchDragging}
      />
      <SortableContext id={containerId} items={itemIds} strategy={verticalListSortingStrategy}>
        <div className={clsx('c-items-list', isTouchDragging && 'is-touch-dragging')}>
          <AnimatePresence initial={false}>
            {items.map(item => {
              // `handle=(if (eq @isSortable false) ".does-not-exist" ".is-sortable")`: dragging (not
              // reordering — see `isSortable`'s doc comment) is disabled outright while a task is
              // mid-edit (mirroring `items-task`'s `isSortable: not(isEditing)` classNameBinding, which
              // removed the `.is-sortable` handle class).
              const editing = item.kind !== 'project' && taskEditor.isEditing(item.id);
              const selected = itemSelector.isSelected(item.id);
              const source: DragSource = { itemId: item.id, itemKind: item.kind, origin: 'list' };

              return (
                <SortableItem
                  key={item.id}
                  id={item.id}
                  source={source}
                  disabled={{ draggable: editing, droppable: !isSortable }}
                  selected={selected}
                >
                  {item.kind === 'project' ? (
                    <ItemsProject item={item} selectBetween={selectBetween} />
                  ) : (
                    <ItemsTask task={item} selectBetween={selectBetween} />
                  )}
                </SortableItem>
              );
            })}
          </AnimatePresence>
        </div>
      </SortableContext>
    </DndScope>
  );
}

export default ItemsList;
