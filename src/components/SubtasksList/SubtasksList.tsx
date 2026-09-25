import { useState } from 'react';
import {
  closestCenter,
  DndContext,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core';
import { arrayMove, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import clsx from 'clsx';
import { AnimatePresence } from 'motion/react';
import type { Subtask } from '../../models/types';
import { generateId } from '../../state';
import { useSortableSensors } from '../../hooks/useSortableSensors';
import { Icon } from '../Icon';
import { TextInput } from '../TextInput';
import { SubtasksItem } from '../SubtasksItem';

// Ports `../app/components/subtasks-list.js` + `../app/templates/components/subtasks-list.hbs`.
//
// `ember-sortable`'s `{{#sortable-group onChange=(action @reorderItems)}}` is replaced by
// `@dnd-kit/core` + `@dnd-kit/sortable`, sensors from `useSortableSensors()` (`MOBILE_SPEC.md` §5.4).
// `ember-animated`'s `eachTransition` (move/fade) is replaced by `motion`'s `AnimatePresence` around
// this list (`UX_IMPROVEMENTS.md` M6): `SubtasksItem`'s root animates height/opacity via the shared
// `collapse` preset on add/remove, same pattern as `ItemsList`'s row enter/exit (M1).
//
// The Ember component mutates the *same* `items` array reference it was handed (`items.addObject`,
// `items.insertAt`, `items.removeObject`, `set(item, 'isCompleted', ...)`), which is automatically
// observed by the caller since Ember arrays are mutable. Since `items` here is a plain immutable
// array, every mutation (add/remove/toggle/rename/reorder) is funneled through the single
// `reorderItems` callback the Ember template already wires up (`reorderItems=(action (mut @task.subtasks))`),
// reporting the *entire* next array — this keeps the prop surface identical to the `.hbs` call site.
// `editingItem` stays private component state, exactly as in the Ember source.

export interface SubtasksListProps {
  items: Subtask[];
  reorderItems(items: Subtask[]): void;
}

export function SubtasksList({ items, reorderItems }: SubtasksListProps) {
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState('');

  const sensors = useSortableSensors();
  // `MOBILE_SPEC.md` §5.4: during a touch drag the list gets `touch-action: none` so the page doesn't
  // scroll while dragging (`TouchSensor`'s activator event is `touchstart`; `MouseSensor`'s is
  // `mousedown`).
  const [isTouchDragging, setIsTouchDragging] = useState(false);

  function createItem(name: string) {
    if (!name) {
      return;
    }
    const newItem: Subtask = { id: generateId('subtask'), name, isCompleted: false };
    reorderItems([...items, newItem]);
  }

  function createItemUnder(item: Subtask) {
    const itemIndex = items.findIndex(i => i.id === item.id);
    const newItem: Subtask = { id: generateId('subtask'), name: '', isCompleted: false };
    const next = [...items];
    next.splice(itemIndex + 1, 0, newItem);
    setEditingItemId(newItem.id);
    reorderItems(next);
  }

  function editItemAbove(item: Subtask) {
    const itemIndex = items.findIndex(i => i.id === item.id);
    if (itemIndex > 0) {
      setEditingItemId(items[itemIndex - 1].id);
    }
  }

  function toggleItem(item: Subtask) {
    reorderItems(items.map(i => (i.id === item.id ? { ...i, isCompleted: !i.isCompleted } : i)));
  }

  function edit(item: Subtask) {
    setEditingItemId(item.id);
  }

  function clearEditor() {
    setEditingItemId(null);
  }

  function deleteItem(item: Subtask) {
    reorderItems(items.filter(i => i.id !== item.id));
  }

  function renameItem(item: Subtask, name: string) {
    reorderItems(items.map(i => (i.id === item.id ? { ...i, name } : i)));
  }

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

    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }

    const oldIndex = items.findIndex(i => i.id === active.id);
    const newIndex = items.findIndex(i => i.id === over.id);
    if (oldIndex === -1 || newIndex === -1) {
      return;
    }

    reorderItems(arrayMove(items, oldIndex, newIndex));
  }

  function handleDragCancel() {
    setIsTouchDragging(false);
  }

  function handleNewItemEnter() {
    createItem(newItemName);
    setNewItemName('');
  }

  return (
    <div className={clsx('c-subtasks', isTouchDragging && 'is-touch-dragging')}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <SortableContext items={items.map(item => item.id)} strategy={verticalListSortingStrategy}>
          <AnimatePresence initial={false}>
            {items.map(item => (
              <SubtasksItem
                key={item.id}
                item={item}
                isEditing={item.id === editingItemId}
                toggleItem={toggleItem}
                edit={edit}
                clearEditor={clearEditor}
                createItemUnder={createItemUnder}
                deleteItem={deleteItem}
                editItemAbove={editItemAbove}
                renameItem={renameItem}
              />
            ))}
          </AnimatePresence>
        </SortableContext>
      </DndContext>

      <div className="c-subtasks__item c-subtasks__item--new">
        <label className="c-subtasks__checkbox" htmlFor="new-subtask">
          <Icon name="plus" />
        </label>

        <TextInput
          className="c-subtasks__name"
          id="new-subtask"
          placeholder="New Subtask"
          value={newItemName}
          update={setNewItemName}
          enter={handleNewItemEnter}
        />
      </div>
    </div>
  );
}

export default SubtasksList;
