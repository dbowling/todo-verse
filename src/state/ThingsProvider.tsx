import type { Ref } from 'react';
import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from 'react';
import type { Project, Tag, Task, ThingsData, UserSettings, View } from '../models/types';
import { createActions, type ThingsActions } from './actions';
import type { Change, Collection } from './diff';
import { diffThingsData } from './diff';
import { diffChangedFields, TASK_PATCH_KEYS } from './fieldDiff';
import { generateId } from './id';
import { REMOTE_ACTION_TYPES, reducer, type Action, type TaskPatch } from './reducer';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

// ---------------------------------------------------------------------------
// `useThings` — ports `../app/routes/application.js` (model + actions) and the `view`/router concept.
// ---------------------------------------------------------------------------

export interface ThingsContextValue {
  data: ThingsData;
  view: View;
  setView(view: View): void;
  actions: ThingsActions;
  /** Current time, refreshed every 30s (`../app/services/clock.js`). Also what `isToday`/`isUpcoming`/
   * `effectiveWhen` should be given so a scheduled item's bucket updates live without rewriting the
   * record — see `models/selectors.ts`. `useClock()` returns this same value. */
  now: Date;
  /** Imperative handle for applying changes that came from another device/the backend. Transport-
   * agnostic: nothing here talks to a network — a PocketBase (or other) adapter built later calls these
   * (or the equivalent `syncRef` handle, for non-React adapter code) when it receives a realtime event. */
  sync: ThingsSync;
}

export const ThingsContext = createContext<ThingsContextValue | null>(null);

// ---------------------------------------------------------------------------
// Sync — transport-agnostic hooks for a future persistence/realtime layer. See DATA_MODEL.md §6.
// ---------------------------------------------------------------------------

export type RemoteUpsert =
  | { collection: 'tasks'; record: Task }
  | { collection: 'projects'; record: Project }
  | { collection: 'tags'; record: Tag }
  | { collection: 'user_settings'; record: UserSettings };

export interface ThingsSync {
  /** Insert-or-replace-by-id a record that arrived from another device/the backend. */
  applyRemoteUpsert(upsert: RemoteUpsert): void;
  /** A record was deleted on another device/the backend. Cascades like the local delete paths do
   * (removing a project removes its tasks; removing a tag strips it from every `tagIds`). */
  applyRemoteDelete(collection: Collection, id: string): void;
  /** Full resync after a reconnect refetch. */
  replaceAll(data: ThingsData): void;
  /** Two devices created a same-named tag while offline: fold `fromId` into `toId`. */
  mergeTag(fromId: string, toId: string): void;
}

export interface LocalChangeEvent {
  action: Action;
  /** What changed, ready to send to a backend as one atomic batch — see `diffThingsData`. */
  changes: Change[];
  prev: ThingsData;
  next: ThingsData;
}

/** Where a commit that fired `onDataChange` came from: a local action (also produces `onLocalChange`) or
 * a `sync.*`/`syncRef` remote action (`REMOTE_ACTION_TYPES`) — see `ThingsProviderProps.onDataChange`. */
export type DataChangeOrigin = 'local' | 'remote';

// ---------------------------------------------------------------------------
// `useItemSelector` — ports `../app/services/item-selector.js`.
// ---------------------------------------------------------------------------

export interface ItemSelectorContextValue {
  items: string[];
  isSelected(id: string): boolean;
  select(...ids: string[]): void;
  toggle(...ids: string[]): void;
  selectOnly(...ids: string[]): void;
  deselect(...ids: string[]): void;
  clear(): void;
  hasItems: boolean;
  hasProjects: boolean;
  /** MOBILE_SPEC.md §5.2: an explicit multi-select mode replacing cmd/shift-click on touch. Entered
   * from `AppHeader`'s "Select" button (compact only — regular layouts never enter it, since mouse
   * users already have cmd/shift). */
  selectionMode: boolean;
  enterSelectionMode(): void;
  /** Also `clear()`s. */
  exitSelectionMode(): void;
}

export const ItemSelectorContext = createContext<ItemSelectorContextValue | null>(null);

// ---------------------------------------------------------------------------
// `useTaskEditor` — ports `../app/services/task-editor.js`.
// ---------------------------------------------------------------------------

export type TaskDraft = Pick<
  Task,
  | 'id'
  | 'name'
  | 'notes'
  | 'order'
  | 'when'
  | 'deadline'
  | 'importance'
  | 'upcomingAt'
  | 'status'
  | 'isInbox'
  | 'isDeleted'
  | 'subtasks'
  | 'processedAt'
  | 'deletedAt'
  | 'projectId'
  | 'tagIds'
>;

export interface TaskEditorContextValue {
  task: TaskDraft | null;
  isEditing(id: string): boolean;
  edit(task: Task): void;
  update(patch: Partial<TaskDraft>): void;
  /** Diffs the current draft against the immutable snapshot taken by `edit()`, deep-comparing arrays
   * (`tagIds`, `subtasks`) and `Date`s by `getTime()`. Returns only the fields that actually changed, so
   * committing an edit (`ItemsTask`'s `stopEditing`) doesn't overwrite fields another device changed on
   * the same task while this one was mid-edit. Empty if nothing changed. */
  changes(): TaskPatch;
  clear(): void;
}

export const TaskEditorContext = createContext<TaskEditorContextValue | null>(null);

// ---------------------------------------------------------------------------
// `useTagsFilter` — ports `../app/services/tags-filter.js`.
// ---------------------------------------------------------------------------

export interface TagsFilterContextValue {
  items: string[];
  isNoTagMode: boolean;
  isAllTagsMode: boolean;
  isSelected(id: string): boolean;
  select(ids: string | string[]): void;
  toggle(ids: string | string[]): void;
  selectOnly(ids: string | string[]): void;
  deselect(ids: string | string[]): void;
  clear(): void;
  enableNoTagMode(): void;
}

export const TagsFilterContext = createContext<TagsFilterContextValue | null>(null);

// ---------------------------------------------------------------------------
// `useModal` — ports `ember-elsewhere` (`to-elsewhere name="modal"`) + `modal-dialog.js`.
// ---------------------------------------------------------------------------

export interface Modal {
  title: ReactNode;
  body: ReactNode;
  /** Called instead of `closeModal` when the user dismisses the dialog (its close button, the scrim,
   * Escape), so a modal holding unsaved state can commit it first. It must close the modal itself. */
  onClose?: () => void;
}

export interface ModalContextValue {
  modal: Modal | null;
  openModal(modal: Modal): void;
  closeModal(): void;
}

export const ModalContext = createContext<ModalContextValue | null>(null);

// ---------------------------------------------------------------------------
// `useToast` — no Ember original, new for the sidebar/tag drop targets. A single transient
// notification (e.g. "That project is no longer available" for a rejected drop), never a queue: a new
// `showToast` replaces whatever's showing. `id` changes on every `showToast` call (even with the same
// message) so `Toast`'s auto-dismiss timer restarts and `AnimatePresence` treats it as a fresh mount.
// ---------------------------------------------------------------------------

export interface ToastState {
  id: string;
  message: string;
  tone: 'warning' | 'info';
}

export interface ShowToastOptions {
  tone?: ToastState['tone'];
}

export interface ToastContextValue {
  toast: ToastState | null;
  showToast(message: string, options?: ShowToastOptions): void;
  /** Dismisses the current toast. `id` is an optional guard — if the toast has already been replaced (a
   * different id is showing, e.g. a stale auto-dismiss timer firing after a newer toast appeared), the
   * call is a no-op. */
  dismissToast(id?: string): void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

function castArray(value: string | string[]): string[] {
  return Array.isArray(value) ? value : [value];
}

export interface ThingsProviderProps {
  initialData?: ThingsData;
  initialView?: View;
  /** Called once per LOCAL action that produced at least one change (never for a remote-origin action
   * applied via `sync`/`syncRef` — that would echo the change right back out). Fired from an effect
   * after the state commits, never during render, and exactly once per action even under React
   * StrictMode. A future PocketBase adapter sends `changes` as one batch. */
  onLocalChange?(event: LocalChangeEvent): void;
  /** Called once per commit that actually changed `data` — both local actions and `sync.*`/`syncRef`
   * remote actions (`REMOTE_ACTION_TYPES`), so a cache (SYNC_DESIGN.md §7, §15) can be saved after a
   * remote change too, not just a local one. Never called for the initial mount (`initialData`), and
   * never called when an action is a no-op (`reducer` returns the same `data` reference). Fired from the
   * same post-commit effect as `onLocalChange`, in commit order; `onLocalChange` semantics are unchanged
   * — it still fires only for local actions. */
  onDataChange?(data: ThingsData, origin: DataChangeOrigin): void;
  /** Imperative handle so non-React adapter code (a realtime subscription callback, outside any
   * component) can push remote changes into the store without needing to be a React consumer. Mirrors
   * `useThings().sync`. */
  syncRef?: Ref<ThingsSync>;
  children: ReactNode;
}

const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS };

export function ThingsProvider({
  initialData,
  initialView = 'inbox',
  onLocalChange,
  onDataChange,
  syncRef,
  children
}: ThingsProviderProps) {
  const [data, setData] = useState<ThingsData>(initialData ?? EMPTY_DATA);
  const dataRef = useRef(data);
  dataRef.current = data;

  const onLocalChangeRef = useRef(onLocalChange);
  onLocalChangeRef.current = onLocalChange;
  const onDataChangeRef = useRef(onDataChange);
  onDataChangeRef.current = onDataChange;
  const pendingChangesRef = useRef<LocalChangeEvent[]>([]);
  const pendingDataChangesRef = useRef<Array<{ data: ThingsData; origin: DataChangeOrigin }>>([]);

  // Wraps the pure `reducer`: computes the next state synchronously (off `dataRef.current`, not a
  // `setData` updater callback, so this never runs twice under StrictMode's updater-purity check),
  // commits it, and — for local-origin actions only — records a diff to flush from an effect after
  // commit. `sync`/`syncRef` (remote-origin actions, see `REMOTE_ACTION_TYPES`) dispatch through this
  // same function but never enqueue a change, which is what prevents an adapter from echoing a change it
  // just applied right back out to itself. Every action that actually changes `data` — local or remote —
  // also queues an `onDataChange` event, since that one fires for both origins (see
  // `ThingsProviderProps.onDataChange`).
  const dispatch = useCallback((action: Action) => {
    const prev = dataRef.current;
    const next = reducer(prev, action);
    if (next === prev) {
      return;
    }

    dataRef.current = next;
    setData(next);

    const isRemote = REMOTE_ACTION_TYPES.has(action.type);
    if (!isRemote) {
      const changes = diffThingsData(prev, next);
      if (changes.length > 0) {
        pendingChangesRef.current.push({ action, changes, prev, next });
      }
    }
    pendingDataChangesRef.current.push({ data: next, origin: isRemote ? 'remote' : 'local' });
  }, []);

  // Flushes any changes `dispatch` queued during the render that just committed. Runs after every
  // commit (cheap no-op when nothing is pending) rather than being keyed to `data`, so it can't miss a
  // batch of dispatches that netted out to a `data` identity change already seen by a previous effect.
  // Never runs for the initial mount, since only `dispatch` enqueues anything to flush.
  useEffect(() => {
    if (pendingChangesRef.current.length > 0) {
      const batch = pendingChangesRef.current;
      pendingChangesRef.current = [];
      for (const event of batch) {
        onLocalChangeRef.current?.(event);
      }
    }
    if (pendingDataChangesRef.current.length > 0) {
      const batch = pendingDataChangesRef.current;
      pendingDataChangesRef.current = [];
      for (const event of batch) {
        onDataChangeRef.current?.(event.data, event.origin);
      }
    }
  });

  const [view, setViewState] = useState<View>(initialView);
  const viewRef = useRef(view);
  viewRef.current = view;

  // item-selector.js
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // MOBILE_SPEC.md §5.2: selection mode, new for touch.
  const [selectionMode, setSelectionMode] = useState(false);

  // tags-filter.js
  const [tagsFilterIds, setTagsFilterIds] = useState<string[]>([]);
  const [isNoTagMode, setIsNoTagMode] = useState(false);

  // task-editor.js
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null);
  const taskSnapshotRef = useRef<TaskDraft | null>(null);

  // modal
  const [modal, setModal] = useState<Modal | null>(null);

  // toast
  const [toast, setToast] = useState<ToastState | null>(null);

  // clock.js — shared with `useClock()`, refreshed every 30s.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(interval);
  }, []);

  // `../app/routes/application.js` `willTransition` action. MOBILE_SPEC.md §5.2: changing view also
  // exits selection mode.
  const setView = useCallback((next: View) => {
    setViewState(next);
    setTagsFilterIds([]);
    setIsNoTagMode(false);
    setSelectionMode(false);
  }, []);

  const actions = useMemo(
    () =>
      createActions(
        dispatch,
        () => dataRef.current,
        () => viewRef.current,
        setView
      ),
    [dispatch, setView]
  );

  const sync = useMemo<ThingsSync>(
    () => ({
      applyRemoteUpsert: upsert => dispatch({ type: 'APPLY_REMOTE_UPSERT', ...upsert }),
      applyRemoteDelete: (collection, id) =>
        dispatch({ type: 'APPLY_REMOTE_DELETE', collection, id }),
      replaceAll: nextData => dispatch({ type: 'REPLACE_ALL', data: nextData }),
      mergeTag: (fromId, toId) => dispatch({ type: 'MERGE_TAG', fromId, toId })
    }),
    [dispatch]
  );

  useImperativeHandle(syncRef, () => sync, [sync]);

  // If the task currently being edited was removed by a remote delete, drop the stale draft instead of
  // letting `stopEditing` resurrect a task that no longer exists. An update (not a removal) intentionally
  // leaves the draft alone — the field-level patch from `changes()` is what reconciles it on commit.
  useEffect(() => {
    if (taskDraft && !data.tasks.some(task => task.id === taskDraft.id)) {
      taskSnapshotRef.current = null;
      setTaskDraft(null);
    }
  }, [data.tasks, taskDraft]);

  const thingsValue = useMemo<ThingsContextValue>(
    () => ({ data, view, setView, actions, now, sync }),
    [data, view, setView, actions, now, sync]
  );

  const itemSelectorValue = useMemo<ItemSelectorContextValue>(() => {
    const isSelected = (id: string) => selectedIds.includes(id);
    const select = (...ids: string[]) => {
      setSelectedIds(prev => {
        const toAdd = ids.filter(id => !prev.includes(id));
        return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
      });
    };
    const deselect = (...ids: string[]) => {
      setSelectedIds(prev => prev.filter(id => !ids.includes(id)));
    };
    const toggle = (...ids: string[]) => {
      setSelectedIds(prev => {
        let next = [...prev];
        for (const id of ids) {
          next = next.includes(id) ? next.filter(x => x !== id) : [...next, id];
        }
        return next;
      });
    };
    const selectOnly = (...ids: string[]) => setSelectedIds(ids);
    const clear = () => setSelectedIds([]);
    const projectIds = new Set(data.projects.map(project => project.id));
    const enterSelectionMode = () => setSelectionMode(true);
    const exitSelectionMode = () => {
      setSelectionMode(false);
      clear();
    };

    return {
      items: selectedIds,
      isSelected,
      select,
      toggle,
      selectOnly,
      deselect,
      clear,
      hasItems: selectedIds.length > 0,
      hasProjects: selectedIds.some(id => projectIds.has(id)),
      selectionMode,
      enterSelectionMode,
      exitSelectionMode
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, data.projects, selectionMode]);

  const tagsFilterValue = useMemo<TagsFilterContextValue>(() => {
    const isSelected = (id: string) => tagsFilterIds.includes(id);
    const select = (ids: string | string[]) => {
      const toAdd = castArray(ids);
      setTagsFilterIds(prev => {
        const filtered = toAdd.filter(id => !prev.includes(id));
        return filtered.length > 0 ? [...prev, ...filtered] : prev;
      });
      setIsNoTagMode(false);
    };
    const deselect = (ids: string | string[]) => {
      const remove = castArray(ids);
      setTagsFilterIds(prev => prev.filter(id => !remove.includes(id)));
    };
    const toggle = (ids: string | string[]) => {
      const toToggle = castArray(ids);
      setTagsFilterIds(prev => {
        let next = [...prev];
        for (const id of toToggle) {
          next = next.includes(id) ? next.filter(x => x !== id) : [...next, id];
        }
        return next;
      });
    };
    const selectOnly = (ids: string | string[]) => {
      const newIds = castArray(ids);
      setTagsFilterIds(newIds);
      setIsNoTagMode(false);
    };
    const clear = () => {
      setTagsFilterIds([]);
      setIsNoTagMode(false);
    };
    const enableNoTagMode = () => {
      setTagsFilterIds([]);
      setIsNoTagMode(true);
    };

    return {
      items: tagsFilterIds,
      isNoTagMode,
      isAllTagsMode: tagsFilterIds.length === 0 && !isNoTagMode,
      isSelected,
      select,
      toggle,
      selectOnly,
      deselect,
      clear,
      enableNoTagMode
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagsFilterIds, isNoTagMode]);

  const taskEditorValue = useMemo<TaskEditorContextValue>(
    () => ({
      task: taskDraft,
      isEditing: (id: string) => taskDraft !== null && taskDraft.id === id,
      edit: (task: Task) => {
        const draft: TaskDraft = {
          id: task.id,
          name: task.name,
          notes: task.notes,
          order: task.order,
          when: task.when,
          deadline: task.deadline,
          importance: task.importance,
          upcomingAt: task.upcomingAt,
          status: task.status,
          isInbox: task.isInbox,
          isDeleted: task.isDeleted,
          subtasks: task.subtasks ?? [],
          processedAt: task.processedAt,
          deletedAt: task.deletedAt,
          projectId: task.projectId,
          tagIds: task.tagIds
        };
        // Immutable snapshot of the original task, kept outside React state so later `update()` calls
        // (which replace `taskDraft`) can't disturb it. `changes()` diffs against this.
        taskSnapshotRef.current = draft;
        setTaskDraft(draft);
      },
      update: (patch: Partial<TaskDraft>) =>
        setTaskDraft(prev => (prev ? { ...prev, ...patch } : prev)),
      changes: (): TaskPatch => {
        if (!taskDraft || !taskSnapshotRef.current) {
          return {};
        }
        return diffChangedFields(taskSnapshotRef.current, taskDraft, TASK_PATCH_KEYS);
      },
      clear: () => {
        taskSnapshotRef.current = null;
        setTaskDraft(null);
      }
    }),
    [taskDraft]
  );

  const modalValue = useMemo<ModalContextValue>(
    () => ({
      modal,
      openModal: (next: Modal) => setModal(next),
      closeModal: () => setModal(null)
    }),
    [modal]
  );

  const toastValue = useMemo<ToastContextValue>(
    () => ({
      toast,
      showToast: (message: string, options?: ShowToastOptions) =>
        setToast({ id: generateId(), message, tone: options?.tone ?? 'warning' }),
      dismissToast: (id?: string) =>
        setToast(prev => (prev && (id === undefined || prev.id === id) ? null : prev))
    }),
    [toast]
  );

  return (
    <ThingsContext.Provider value={thingsValue}>
      <ItemSelectorContext.Provider value={itemSelectorValue}>
        <TagsFilterContext.Provider value={tagsFilterValue}>
          <TaskEditorContext.Provider value={taskEditorValue}>
            <ModalContext.Provider value={modalValue}>
              <ToastContext.Provider value={toastValue}>{children}</ToastContext.Provider>
            </ModalContext.Provider>
          </TaskEditorContext.Provider>
        </TagsFilterContext.Provider>
      </ItemSelectorContext.Provider>
    </ThingsContext.Provider>
  );
}
