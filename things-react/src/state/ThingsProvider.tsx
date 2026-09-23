import type { ReactNode } from 'react';
import { createContext, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Task, ThingsData, View } from '../models/types';
import { createActions, type ThingsActions } from './actions';
import { reducer } from './reducer';

// ---------------------------------------------------------------------------
// `useThings` — ports `../app/routes/application.js` (model + actions) and the `view`/router concept.
// ---------------------------------------------------------------------------

export interface ThingsContextValue {
  data: ThingsData;
  view: View;
  setView(view: View): void;
  actions: ThingsActions;
}

export const ThingsContext = createContext<ThingsContextValue | null>(null);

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
}

export interface ModalContextValue {
  modal: Modal | null;
  openModal(modal: Modal): void;
  closeModal(): void;
}

export const ModalContext = createContext<ModalContextValue | null>(null);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

function castArray(value: string | string[]): string[] {
  return Array.isArray(value) ? value : [value];
}

export interface ThingsProviderProps {
  initialData?: ThingsData;
  initialView?: View;
  children: ReactNode;
}

const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [] };

export function ThingsProvider({ initialData, initialView = 'inbox', children }: ThingsProviderProps) {
  const [data, dispatch] = useReducer(reducer, initialData ?? EMPTY_DATA);
  const dataRef = useRef(data);
  dataRef.current = data;

  const [view, setViewState] = useState<View>(initialView);
  const viewRef = useRef(view);
  viewRef.current = view;

  // item-selector.js
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // tags-filter.js
  const [tagsFilterIds, setTagsFilterIds] = useState<string[]>([]);
  const [isNoTagMode, setIsNoTagMode] = useState(false);

  // task-editor.js
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null);

  // modal
  const [modal, setModal] = useState<Modal | null>(null);

  // `../app/routes/application.js` `willTransition` action.
  const setView = useCallback((next: View) => {
    setViewState(next);
    setTagsFilterIds([]);
    setIsNoTagMode(false);
  }, []);

  const actions = useMemo(
    () => createActions(dispatch, () => dataRef.current, () => viewRef.current, setView),
    [setView]
  );

  const thingsValue = useMemo<ThingsContextValue>(
    () => ({ data, view, setView, actions }),
    [data, view, setView, actions]
  );

  // `../app/services/data.js` `updateUpcomingItems` task: every 2s, flip due "upcoming" items to "today".
  useEffect(() => {
    const interval = setInterval(() => {
      dispatch({ type: 'ADVANCE_DUE_UPCOMING_ITEMS', now: new Date(new Date().toDateString()) });
    }, 2000);
    return () => clearInterval(interval);
  }, []);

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

    return {
      items: selectedIds,
      isSelected,
      select,
      toggle,
      selectOnly,
      deselect,
      clear,
      hasItems: selectedIds.length > 0,
      hasProjects: selectedIds.some(id => projectIds.has(id))
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, data.projects]);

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
      edit: (task: Task) =>
        setTaskDraft({
          id: task.id,
          name: task.name,
          notes: task.notes,
          order: task.order,
          when: task.when,
          deadline: task.deadline,
          upcomingAt: task.upcomingAt,
          status: task.status,
          isInbox: task.isInbox,
          isDeleted: task.isDeleted,
          subtasks: task.subtasks ?? [],
          processedAt: task.processedAt,
          deletedAt: task.deletedAt,
          projectId: task.projectId,
          tagIds: task.tagIds
        }),
      update: (patch: Partial<TaskDraft>) => setTaskDraft(prev => (prev ? { ...prev, ...patch } : prev)),
      clear: () => setTaskDraft(null)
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

  return (
    <ThingsContext.Provider value={thingsValue}>
      <ItemSelectorContext.Provider value={itemSelectorValue}>
        <TagsFilterContext.Provider value={tagsFilterValue}>
          <TaskEditorContext.Provider value={taskEditorValue}>
            <ModalContext.Provider value={modalValue}>{children}</ModalContext.Provider>
          </TaskEditorContext.Provider>
        </TagsFilterContext.Provider>
      </ItemSelectorContext.Provider>
    </ThingsContext.Provider>
  );
}
