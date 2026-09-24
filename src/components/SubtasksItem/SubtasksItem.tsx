import clsx from 'clsx';
import { useEffect, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Subtask } from '../../models/types';
import { Icon } from '../Icon';
import { TextInput } from '../TextInput';

// Ports `../app/components/subtasks-item.js` + `../app/templates/components/subtasks-item.hbs`.
//
// `ember-sortable`'s `{{#sortable-item ... handle=".js-handle"}}` is replaced by `@dnd-kit/sortable`'s
// `useSortable` — the drag listeners are only applied to the `.js-handle` element, matching the Ember
// `handle` option, while `setNodeRef`/the transform style apply to the item root.

function isCaretAtStart(input: HTMLInputElement): boolean {
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

export interface SubtasksItemProps {
  item: Subtask;
  /** `editingItem === item` in the Ember source, hoisted to a prop since `editingItem` itself is
   * private state owned by `SubtasksList`. */
  isEditing: boolean;
  /** `{{action @toggleItem @item}}` */
  toggleItem(item: Subtask): void;
  /** `edit=(action "edit")`, invoked on `focusIn` (`startEditing`). */
  edit(item: Subtask): void;
  /** `clearEditor=(action "clearEditor")`, invoked (with `blurInput`) on `focusOut`/`escape-press`. */
  clearEditor(): void;
  /** `{{action @createItemUnder @item}}` */
  createItemUnder(item: Subtask): void;
  /** `{{action @deleteItem @item}}` */
  deleteItem(item: Subtask): void;
  /** `{{action @editItemAbove @item}}` */
  editItemAbove(item: Subtask): void;
  /** Not a distinct named action in the Ember source (`update=(action (mut @item.name))` mutated the
   * shared array element in place); added so the immutable parent list can be told about the rename. */
  renameItem(item: Subtask, name: string): void;
}

export function SubtasksItem({
  item,
  isEditing,
  toggleItem,
  edit,
  clearEditor,
  createItemUnder,
  deleteItem,
  editItemAbove,
  renameItem
}: SubtasksItemProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id
  });

  function setRefs(node: HTMLDivElement | null) {
    rootRef.current = node;
    setNodeRef(node);
  }

  useEffect(() => {
    if (!isEditing) {
      return;
    }

    // `run.next(this, this.focusInput)` in `didReceiveAttrs`.
    const timeoutId = window.setTimeout(focusInput, 0);
    return () => window.clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing]);

  function focusInput() {
    const inputEl = rootRef.current?.querySelector<HTMLInputElement>('.js-input');
    if (!inputEl) {
      return;
    }

    inputEl.focus();
    // Move cursor to end of input.
    inputEl.selectionStart = inputEl.value.length;
    inputEl.selectionEnd = inputEl.value.length;
  }

  function blurInput() {
    const inputEl = rootRef.current?.querySelector<HTMLInputElement>('.js-input');
    if (inputEl && inputEl === document.activeElement) {
      inputEl.blur();
    }
  }

  function stopEditing() {
    clearEditor();
    blurInput();
  }

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && isCaretAtStart(event.currentTarget)) {
      blurInput();
      editItemAbove(item);
      deleteItem(item);
    }
  }

  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setRefs}
      style={style}
      className={clsx(
        'c-subtasks__item',
        item.isCompleted && 'is-completed',
        isEditing && 'is-editing',
        isDragging && 'is-dragging'
      )}
    >
      <div className="c-subtasks__checkbox" onClick={() => toggleItem(item)}>
        <Icon name={item.isCompleted ? 'checkbox-mark' : 'subtask-checkbox'} />
      </div>

      <TextInput
        className="c-subtasks__name js-input"
        value={item.name}
        update={name => renameItem(item, name)}
        enter={() => createItemUnder(item)}
        escapePress={() => stopEditing()}
        onKeyDown={handleInputKeyDown}
        onFocus={() => edit(item)}
        onBlur={() => stopEditing()}
      />

      <div className="c-subtasks__action" onClick={() => deleteItem(item)}>
        <Icon name="subtask-delete" />
      </div>

      <div
        className="c-subtasks__action c-subtasks__action--handle js-handle"
        {...attributes}
        {...listeners}
      >
        <Icon name="handle" />
      </div>
    </div>
  );
}

export default SubtasksItem;
