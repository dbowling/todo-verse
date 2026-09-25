import {
  useEffect,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react';
import clsx from 'clsx';
import { AnimatePresence, m, useIsPresent, type Variants } from 'motion/react';
import type { Task } from '../../models/types';
import {
  isCanceled,
  isProcessed,
  isSomeday,
  isTaskShownInProjectSomeday
} from '../../models/selectors';
import { useItemSelector, useTaskEditor, useThings } from '../../state';
import { collapse, durations, easings } from '../../motion';
import { TaskForm } from '../TaskForm';
import { TaskInfo } from '../TaskInfo';

// Ports `../app/components/items-task.js` + `../app/templates/components/items-task.hbs`.
//
// `taskEditor`/`itemSelector` services -> `useTaskEditor()`/`useItemSelector()`. `router.currentRouteName`
// -> `useThings().view`. The `{{#sortable-item}}` wrapper element (`distance=2`, `handle=".is-sortable"`,
// `class=(if (is-selected item) 'is-selected')`) lives one level up, in `ItemsList`'s `SortableItem` —
// this component only renders what `items-task.hbs`'s own root renders, unchanged (`c-item js-item`
// plus its `classNameBindings`, and `data-item-id`).
//
// The Ember source animated the `TaskInfo`/`TaskForm` swap's height with `ember-animated`; that's
// replaced by `motion`'s `AnimatePresence` (no `layout` prop — this row already sits inside dnd-kit's
// `SortableItem`) wrapping each side in an `m.div` with the shared `collapse` preset (UX_IMPROVEMENTS.md
// M5). Both sides stay in flow during the swap (not `mode="popLayout"`, which pops the exiting side out
// of flow and makes the row snap to the new height), and the exit uses the enter's easing, so the
// outgoing side's shrink and the incoming side's growth sum to one smooth height change. `.c-item`'s own `transition: all` still handles the padding/margin/
// box-shadow change from `is-editing`, tuned to the same `base` duration so both finish together.

const editorSwap: Variants = {
  ...collapse,
  exit: {
    height: 0,
    opacity: 0,
    overflow: 'hidden',
    transition: { duration: durations.base, ease: easings.easeOut }
  }
};

// One side of the `TaskInfo`/`TaskForm` swap. `inert` while it animates out, so the outgoing form can't
// take focus or clicks.
function EditorSwapSide({ children }: { children: ReactNode }) {
  const isPresent = useIsPresent();
  return (
    <m.div variants={editorSwap} initial="initial" animate="animate" exit="exit" inert={!isPresent}>
      {children}
    </m.div>
  );
}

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

  // MOBILE_SPEC.md §5.1: pointer-aware handling. A touch must never select on pointerdown (selecting
  // there would fire whenever a scroll starts), so `lastPointerTypeRef` — set from the `pointerdown`
  // that precedes every `mousedown`/`click` — gates both: `handleMouseDown` skips the desktop
  // select-on-mousedown behavior for a touch/pen pointer (browsers still send a compatibility
  // `mousedown` after a real tap), and `handleClick` only acts for a touch/pen pointer, leaving mouse
  // clicks alone (mouse selection/edit already happens via `onMouseDown`/`onDoubleClick`).
  const lastPointerTypeRef = useRef<string | null>(null);

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    lastPointerTypeRef.current = event.pointerType;
  }

  function handleMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    if (lastPointerTypeRef.current === 'touch' || lastPointerTypeRef.current === 'pen') {
      return;
    }
    selectTask(event);
  }

  function handleClick(event: ReactMouseEvent<HTMLDivElement>) {
    const pointerType = lastPointerTypeRef.current;
    if (pointerType !== 'touch' && pointerType !== 'pen') {
      return;
    }

    // Ignore taps inside the open form, inside the checkbox, and inside portaled content (sheets and
    // popovers opened from this item bubble here through the React tree).
    const target = event.target as HTMLElement;
    if (editing || !rootRef.current?.contains(target) || target.closest('.js-checkbox')) {
      return;
    }

    if (itemSelector.selectionMode) {
      itemSelector.toggle(task.id);
    } else {
      startEditing();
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
      onPointerDown={handlePointerDown}
      onMouseDown={handleMouseDown}
      onDoubleClick={startEditing}
      onClick={handleClick}
    >
      <AnimatePresence initial={false}>
        {editing ? (
          <EditorSwapSide key="form">
            <TaskForm placeholder={placeholder} stopEditing={stopEditing} />
          </EditorSwapSide>
        ) : (
          <EditorSwapSide key="info">
            <TaskInfo
              task={task}
              placeholder={placeholder}
              isProjectShown={isProjectShown}
              toggleCheckbox={toggleCheckbox}
            />
          </EditorSwapSide>
        )}
      </AnimatePresence>
    </div>
  );
}

export default ItemsTask;
