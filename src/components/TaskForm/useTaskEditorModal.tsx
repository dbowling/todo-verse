import { useEffect, useRef } from 'react';
import type { Item } from '../../models/types';
import { useModal, useTaskEditor, useThings } from '../../state';
import { TaskForm } from './TaskForm';

/**
 * K5 (VIEWS_SPEC.md §1.4, KB18) / E2: "double-click or Enter opens the item" for views whose items aren't
 * list rows (the Kanban board, the Eisenhower matrix). Enter is already handled app-wide (`AppMain`'s
 * keyup handler calls `taskEditor.edit(task)` for the last-selected item exactly like a list row would),
 * but there's no row for the task editor to swap into in place, so this watches `taskEditor.task` and
 * opens it in the shared modal instead — a popover on desktop, a sheet on compact (`ModalDialog`'s
 * existing responsive split). `owns` says whether a task id is one of the caller's own items (an editor
 * opened from somewhere else is not its concern).
 *
 * Returns `openTask`, for double-click: it only calls `taskEditor.edit`, the same as Enter, so both
 * routes go through the effect below.
 */
export function useTaskEditorModal(owns: (taskId: string) => boolean): (item: Item) => void {
  const { actions } = useThings();
  const taskEditor = useTaskEditor();
  const { openModal, closeModal } = useModal();
  const openTaskIdRef = useRef<string | null>(null);

  // The modal's `stopEditing`/`onClose` are captured once, when it opens, but the draft keeps changing
  // while it's open: read the editor and actions through refs so committing sees the latest draft (a
  // closure over the opening render's `taskEditor` diffs the untouched draft and saves nothing).
  const latest = useRef({ taskEditor, actions, closeModal });
  latest.current = { taskEditor, actions, closeModal };

  function commitAndCloseTaskEditor() {
    const { taskEditor: editor, actions: currentActions, closeModal: close } = latest.current;
    const draft = editor.task;
    if (draft) {
      // Only the fields that actually changed, like `ItemsTask`'s own `stopEditing` -- see its comment.
      const patch = editor.changes();
      if (Object.keys(patch).length > 0) {
        currentActions.updateTask(draft.id, patch);
      }
    }
    editor.clear();
    close();
  }

  useEffect(() => {
    const task = taskEditor.task;
    if (!task) {
      openTaskIdRef.current = null;
      return;
    }
    if (!owns(task.id)) {
      return;
    }
    if (openTaskIdRef.current === task.id) {
      // Already showing this task's modal.
      return;
    }
    openTaskIdRef.current = task.id;
    openModal({
      title: task.name || 'New To-Do',
      body: <TaskForm stopEditing={commitAndCloseTaskEditor} />,
      // Dismissing the dialog (close button, scrim, Escape) saves the draft too, like clicking outside
      // an inline row editor does.
      onClose: commitAndCloseTaskEditor
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskEditor.task?.id]);

  return function openTask(item: Item) {
    if (item.kind === 'task') {
      taskEditor.edit(item);
    }
  };
}

export default useTaskEditorModal;
