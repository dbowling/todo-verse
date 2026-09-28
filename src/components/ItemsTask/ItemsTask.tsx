import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react';
import clsx from 'clsx';
import { useDndContext } from '@dnd-kit/core';
import { AnimatePresence, m, useIsPresent, type Variants } from 'motion/react';
import type { Task } from '../../models/types';
import {
  isCanceled,
  isProcessed,
  isSomeday,
  isTaskShownInProjectSomeday
} from '../../models/selectors';
import { useItemSelector, useTaskEditor, useThings } from '../../state';
import { collapse, completionLingerMs, durations, easings } from '../../motion';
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
//
// The Ember original's `toggleCheckbox` called `markItemsAs` straight away, so completing a to-do
// removed it from the list on the same frame with no `ember-animated` transition to drop. `markAs` had
// no linger either. UX_IMPROVEMENTS.md M9 adds one: completing (never un-completing) delays the write
// for `completionLingerMs` so the checked row is visible for a beat before the M1 exit takes it away —
// see `toggleCheckbox`/`pendingComplete` below.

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
  // Each editing session gets its own `TaskForm` key. Reopening the editor while the previous form is
  // still animating out would otherwise make `AnimatePresence` revive that same instance, whose
  // mount-only effects (focusing the title input, which Escape relies on) wouldn't run again.
  const editSessionRef = useRef(0);
  const wasEditingRef = useRef(editing);
  if (editing && !wasEditingRef.current) {
    editSessionRef.current += 1;
  }
  wasEditingRef.current = editing;
  const selected = itemSelector.isSelected(task.id);
  const someday = isSomeday(task) || isTaskShownInProjectSomeday(task, now);
  const isProjectShown = typeof view === 'string' && ['logbook', 'trash', 'today'].includes(view);

  const rootRef = useRef<HTMLDivElement | null>(null);

  // WP3: a plain mousedown on a row that's already part of a multi-selection would otherwise collapse
  // that selection down to just this row (`selectOnly` below) before a drag ever gets a chance to read
  // it — so `resolveDragIds` would only ever see one item. Deferring `selectOnly` to the matching click
  // lets a drag start (and snapshot the *whole* selection, via `AppDndProvider`'s `onDragStart`) while a
  // plain click (no drag) still collapses the selection exactly as before. `useDndContext()` (safe to
  // call with no `DndContext` ancestor — this component also has a story with none — unlike
  // `useDndMonitor`, which would throw) clears the deferral as soon as any drag actually starts.
  const deferSelectOnlyRef = useRef(false);
  const dndContext = useDndContext();
  useEffect(() => {
    if (dndContext.active) {
      deferSelectOnlyRef.current = false;
    }
  }, [dndContext.active]);

  // M9 completion linger: clicking the checkbox to *complete* a to-do (never to un-complete, and never
  // the ActionsBar/keyboard batch actions, which call `markItemsAs` directly) shows it checked right
  // away but delays the actual `markItemsAs` write for `completionLingerMs`, so the row is visibly
  // checked for a beat before the M1 exit removes it — this is "as Things" behavior, not an animation,
  // so it isn't skipped by `MotionGlobalConfig.skipAnimations`. A second checkbox click during the
  // linger cancels it (unchecked, nothing written). `pendingCompleteRef` mirrors the state for the
  // unmount cleanup below, which must read the latest value without depending on it.
  const [pendingComplete, setPendingComplete] = useState(false);
  const pendingCompleteRef = useRef(false);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearPendingTimer() {
    if (pendingTimerRef.current !== null) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }

  // Unmounting mid-linger (switching views, or anything else that removes this row from the tree)
  // must not silently drop the completion — commit it immediately instead of losing it.
  function commitPendingComplete() {
    if (!pendingCompleteRef.current) {
      return;
    }
    clearPendingTimer();
    pendingCompleteRef.current = false;
    setPendingComplete(false);
    actions.markItemsAs([task.id], 'completed');
  }

  function cancelPendingComplete() {
    clearPendingTimer();
    pendingCompleteRef.current = false;
    setPendingComplete(false);
  }

  function startEditing() {
    if (taskEditor.isEditing(task.id)) {
      return;
    }
    // M9: opening the editor mid-linger commits the completion now. Since M5 this row stays mounted
    // (only its `TaskInfo`/`TaskForm` child swaps), so the unmount cleanup wouldn't catch it and the
    // timer would otherwise complete the to-do while it's open in the editor.
    commitPendingComplete();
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
  const commitPendingCompleteRef = useRef(commitPendingComplete);
  commitPendingCompleteRef.current = commitPendingComplete;

  useEffect(() => {
    return () => {
      commitPendingCompleteRef.current();
      stopEditingRef.current();
      deselectRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleCheckbox() {
    if (pendingCompleteRef.current) {
      cancelPendingComplete();
      return;
    }

    if (isProcessed(task)) {
      actions.markItemsAs([task.id], 'new');
      return;
    }

    pendingCompleteRef.current = true;
    setPendingComplete(true);
    pendingTimerRef.current = setTimeout(() => {
      pendingTimerRef.current = null;
      pendingCompleteRef.current = false;
      setPendingComplete(false);
      actions.markItemsAs([task.id], 'completed');
    }, completionLingerMs);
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
    } else if (itemSelector.isSelected(task.id) && itemSelector.items.length > 1) {
      deferSelectOnlyRef.current = true;
    } else {
      deferSelectOnlyRef.current = false;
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
      if (deferSelectOnlyRef.current) {
        deferSelectOnlyRef.current = false;
        itemSelector.selectOnly(task.id);
      }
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
          <EditorSwapSide key={`form-${editSessionRef.current}`}>
            <TaskForm placeholder={placeholder} stopEditing={stopEditing} />
          </EditorSwapSide>
        ) : (
          <EditorSwapSide key="info">
            <TaskInfo
              task={task}
              placeholder={placeholder}
              isProjectShown={isProjectShown}
              toggleCheckbox={toggleCheckbox}
              checked={pendingComplete ? true : undefined}
            />
          </EditorSwapSide>
        )}
      </AnimatePresence>
    </div>
  );
}

export default ItemsTask;
