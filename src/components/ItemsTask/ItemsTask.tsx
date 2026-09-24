import { useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import clsx from 'clsx';
import type { Task } from '../../models/types';
import {
  isCanceled,
  isProcessed,
  isSomeday,
  isTaskShownInProjectSomeday
} from '../../models/selectors';
import { useItemSelector, useTaskEditor, useThings } from '../../state';
import { TaskForm } from '../TaskForm';
import { TaskInfo } from '../TaskInfo';

// Ports `../app/components/items-task.js` + `../app/templates/components/items-task.hbs`.
//
// `taskEditor`/`itemSelector` services -> `useTaskEditor()`/`useItemSelector()`. `router.currentRouteName`
// -> `useThings().view`. The `{{#sortable-item}}` wrapper element (`distance=2`, `handle=".is-sortable"`,
// `class=(if (is-selected item) 'is-selected')`) lives one level up, in `ItemsList`'s `SortableItem` —
// this component only renders what `items-task.hbs`'s own root renders, unchanged (`c-item js-item`
// plus its `classNameBindings`, and `data-item-id`).

export interface ItemsTaskProps {
  task: Task;
  placeholder?: string;
  /** `selectBetween=@selectBetween` — the `app-main` "select between" action, threaded through `items-list`. */
  selectBetween?(element: HTMLElement): void;
}

export function ItemsTask({ task, placeholder = 'New To-Do', selectBetween }: ItemsTaskProps) {
  const { view, actions, now } = useThings();
  const itemSelector = useItemSelector();
  const taskEditor = useTaskEditor();

  const editing = taskEditor.isEditing(task.id);
  const selected = itemSelector.isSelected(task.id);
  const someday = isSomeday(task) || isTaskShownInProjectSomeday(task, now);
  const isProjectShown = typeof view === 'string' && ['logbook', 'trash', 'today'].includes(view);

  const rootRef = useRef<HTMLDivElement | null>(null);

  function startEditing() {
    if (taskEditor.isEditing(task.id)) {
      return;
    }
    taskEditor.edit(task);
  }

  function stopEditing() {
    if (!taskEditor.isEditing(task.id)) {
      return;
    }
    const draft = taskEditor.task;
    if (!draft) {
      return;
    }
    // Only send the fields that actually changed since `edit()` was called — sending the whole draft
    // would clobber any field another device changed on this task while it was mid-edit here.
    const patch = taskEditor.changes();
    if (Object.keys(patch).length > 0) {
      actions.updateTask(draft.id, patch);
    }
    taskEditor.clear();
  }

  // `willDestroyElement`: commit any in-progress edit, then deselect. The Ember original defers the
  // deselect a tick (`run.next`) to dodge a "backtracking re-render" warning that doesn't apply here.
  const stopEditingRef = useRef(stopEditing);
  stopEditingRef.current = stopEditing;
  const deselectRef = useRef(() => itemSelector.deselect(task.id));
  deselectRef.current = () => itemSelector.deselect(task.id);

  useEffect(() => {
    return () => {
      stopEditingRef.current();
      deselectRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleCheckbox() {
    actions.markItemsAs([task.id], isProcessed(task) ? 'new' : 'completed');
  }

  function selectTask(event: ReactMouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.classList.contains('js-checkbox')) {
      return;
    }

    if (event.shiftKey && itemSelector.hasItems) {
      itemSelector.select(task.id);
      if (rootRef.current) {
        selectBetween?.(rootRef.current);
      }
    } else if (event.metaKey) {
      itemSelector.toggle(task.id);
    } else {
      itemSelector.selectOnly(task.id);
    }
  }

  return (
    <div
      ref={rootRef}
      data-item-id={task.id}
      className={clsx(
        'c-item',
        'js-item',
        isCanceled(task) && 'is-canceled',
        someday && 'is-someday',
        editing && 'is-editing',
        selected && 'is-selected',
        !editing && 'is-sortable'
      )}
      onMouseDown={selectTask}
      onDoubleClick={startEditing}
    >
      {editing ? (
        <TaskForm placeholder={placeholder} stopEditing={stopEditing} />
      ) : (
        <TaskInfo
          task={task}
          placeholder={placeholder}
          isProjectShown={isProjectShown}
          toggleCheckbox={toggleCheckbox}
        />
      )}
    </div>
  );
}

export default ItemsTask;
