import { useState, type ReactNode } from 'react';
import {
  DndContext,
  closestCenter,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import type { Item } from '../../models/types';
import { useItemSelector, useTaskEditor, useThings } from '../../state';
import { useSortableSensors } from '../../hooks/useSortableSensors';
import { ItemsProject } from '../ItemsProject';
import { ItemsTask } from '../ItemsTask';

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
// `animated-container`/`animated-each` (`ember-animated`) are dropped per the conversion spec.
// `@items` is expected pre-sorted by the caller (the `.hbs` call sites do `sort-by "order"` before
// handing items to `items-list`), so this component renders them in the given order.

interface SortableItemProps {
  id: string;
  disabled: boolean;
  selected: boolean;
  children: ReactNode;
}

// Ports `ember-sortable`'s `{{#sortable-item}}` wrapper element itself.
function SortableItem({ id, disabled, selected, children }: SortableItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled
  });

  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={clsx('sortable-item', selected && 'is-selected', isDragging && 'is-dragging')}
      {...attributes}
      {...listeners}
    >
      {children}
    </div>
  );
}

export interface ItemsListProps {
  items: Item[];
  /** `@isSortable` — `false` disables drag-and-drop entirely (e.g. the read-only upcoming/logbook
   * sub-lists in `project.hbs`). Defaults to `true`. */
  isSortable?: boolean;
  /** `@selectBetween` — the `app-main` "select between" action, forwarded to every `items-task`/`items-project`. */
  selectBetween?(element: HTMLElement): void;
}

export function ItemsList({ items, isSortable = true, selectBetween }: ItemsListProps) {
  const { actions } = useThings();
  const itemSelector = useItemSelector();
  const taskEditor = useTaskEditor();

  const sensors = useSortableSensors();
  // `MOBILE_SPEC.md` §5.4: during a touch drag the list gets `touch-action: none` so the page doesn't
  // scroll while dragging. `TouchSensor`'s activator event is `touchstart`; `MouseSensor`'s is
  // `mousedown` — checking `activatorEvent.type` tells them apart without any pointer-type plumbing.
  const [isTouchDragging, setIsTouchDragging] = useState(false);

  function isTouchDragEvent(event: DragStartEvent | DragEndEvent | DragCancelEvent) {
    return event.activatorEvent.type === 'touchstart';
  }

  function handleDragStart(event: DragStartEvent) {
    if (isTouchDragEvent(event)) {
      setIsTouchDragging(true);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    setIsTouchDragging(false);

    if (!isSortable) {
      return;
    }

    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }

    const ids = items.map(item => item.id);
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex === -1 || newIndex === -1) {
      return;
    }

    actions.reorderItems(arrayMove(ids, oldIndex, newIndex));
  }

  function handleDragCancel() {
    setIsTouchDragging(false);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <SortableContext items={items.map(item => item.id)} strategy={verticalListSortingStrategy}>
        <div className={clsx('c-items-list', isTouchDragging && 'is-touch-dragging')}>
          {items.map(item => {
            // `handle=(if (eq @isSortable false) ".does-not-exist" ".is-sortable")`: disabled outright
            // when the list isn't sortable, and also while a task is mid-edit (mirroring `items-task`'s
            // `isSortable: not(isEditing)` classNameBinding, which removed the `.is-sortable` handle class).
            const editing = item.kind !== 'project' && taskEditor.isEditing(item.id);
            const disabled = !isSortable || editing;
            const selected = itemSelector.isSelected(item.id);

            return (
              <SortableItem key={item.id} id={item.id} disabled={disabled} selected={selected}>
                {item.kind === 'project' ? (
                  <ItemsProject item={item} selectBetween={selectBetween} />
                ) : (
                  <ItemsTask task={item} selectBetween={selectBetween} />
                )}
              </SortableItem>
            );
          })}
        </div>
      </SortableContext>
    </DndContext>
  );
}

export default ItemsList;
