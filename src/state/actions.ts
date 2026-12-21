// Binds the pure `reducer` to a `dispatch` function and exposes it as the named action-methods
// described in `../app/routes/application.js` (`this.send('...')`) — this is what `useThings().actions`
// returns. Items are addressed by id everywhere (never by object reference).

import type { Dispatch } from 'react';
import type { Importance, Status, ThingsData, UserSettings, View, When } from '../models/types';
import { keyAfterLast } from '../models/order';
import { generateId } from './id';
import type {
  Action,
  ItemImportanceChange,
  MoveToColumnPosition,
  MoveToColumnTarget,
  ProjectPatch,
  TaskPatch
} from './reducer';

export interface ThingsActions {
  setItemName(id: string, name: string): void;
  setItemNotes(id: string, notes: string): void;
  markItemsAs(ids: string | string[], status: Status, childrenStatus?: Status): void;
  setItemsDeadline(ids: string | string[], deadline: Date | null): void;
  /** E4: `importance: null` means "undecided" on purpose (VIEWS_SPEC EM3), not "leave unchanged". */
  setImportance(ids: string | string[], importance: Importance): void;
  /** E4: refuses (leaves the item alone) for an item with no deadline unless `deadline` is passed, which
   * then fills it in — importance and deadline in one update. */
  commit(ids: string | string[], deadline?: Date): void;
  /** E4 (EM15): `important`, and no deadline when `removeDeadline` — one update per item. */
  uncommit(ids: string | string[], options: { removeDeadline: boolean }): void;
  /** E6 (§2.4): a matrix drop as one action — each item's importance and/or deadline (an absent field is
   * left alone; `null` is a value) change together, so every record syncs as one update. */
  setImportanceAndDeadline(changes: ItemImportanceChange[]): void;
  reorderItems(ids: string[]): void;
  deleteItems(ids: string | string[]): void;
  undeleteItems(ids: string | string[]): void;
  destroyDeletedItems(): void;
  setItemsWhen(ids: string | string[], when: When, date?: Date | null): void;
  addItemTag(id: string, tagId: string): void;
  removeItemTag(id: string, tagId: string): void;
  setItemTags(id: string, tagIds: string[]): void;
  moveTasksToInbox(ids: string | string[]): void;
  moveTasksToProject(ids: string | string[], projectId: string | null): void;
  /** K5 (VIEWS_SPEC.md §1.3/§1.10, KB16): the board's positioned drop — same effect as
   * `moveTasksToInbox`/`setItemsWhen`/`markItemsAs('completed')` for `column`, plus an `order` key
   * placing the moved items between `position`'s neighbours, in one update per record. */
  moveToColumn(
    ids: string | string[],
    column: MoveToColumnTarget,
    options?: { date?: Date | null; position?: MoveToColumnPosition }
  ): void;
  /** Creates a task using the current `view` to seed `isInbox`/`when`/`projectId`, as the Ember
   * `createTask` route action did with `router.currentRouteName`. Returns the new task's id.
   * AF6 (AO7, AE4): `areaId` is the area to capture into (the focused or viewed area); it is added as a tag
   * only when the new to-do would not already inherit it from its project. */
  createTask(areaId?: string | null): string;
  /** Creates a project and switches `view` to it, mirroring `transitionTo('project', project)`. AF6 (AO7):
   * `areaId` tags it with that area, in the same create. */
  createProject(areaId?: string | null): string;
  createTag(name: string): string;
  setTagName(id: string, name: string): void;
  /** AF1 (AREAS_AND_OKRS §3.6): a new area, or the existing tag of that name (trimmed, case-insensitive)
   * promoted — server tag names are unique. Returns the tag's id. */
  createArea(name: string): string;
  /** AF1: promote (keys for the area and for every project carrying it) or demote (the projects' entries
   * stay, to be reused if the tag is promoted again). */
  setTagIsArea(id: string, isArea: boolean): void;
  /** AF1: the area tags in their new displayed order; one drag changes one tag. */
  reorderAreas(ids: string[]): void;
  /** AF1: one area group's projects in their new order; one drag changes one project's
   * `areaOrder[areaId]`, never another group's. */
  reorderAreaProjects(areaId: string, ids: string[]): void;
  deleteTag(id: string): void;
  updateTask(id: string, patch: TaskPatch): void;
  updateProject(id: string, patch: ProjectPatch): void;
  /** PREFERENCES.md §5.1: one local action, one outbox unit, one `user_settings` update carrying only the
   * changed fields. Readers use `usePreferences()`, not this directly. */
  setPreferences(patch: Partial<UserSettings>): void;
}

/** AF6: `areaId` names a live area tag (a deleted or demoted one captures nothing). */
function isAreaTag(data: ThingsData, areaId: string | null | undefined): areaId is string {
  return Boolean(areaId) && data.tags.some(tag => tag.id === areaId && tag.isArea);
}

function castArray(ids: string | string[]): string[] {
  return Array.isArray(ids) ? ids : [ids];
}

export function createActions(
  dispatch: Dispatch<Action>,
  getData: () => ThingsData,
  getView: () => View,
  setView: (view: View) => void
): ThingsActions {
  return {
    setItemName(id, name) {
      dispatch({ type: 'SET_ITEM_NAME', id, name });
    },

    setItemNotes(id, notes) {
      dispatch({ type: 'SET_ITEM_NOTES', id, notes });
    },

    markItemsAs(ids, status, childrenStatus) {
      dispatch({ type: 'MARK_ITEMS_AS', ids: castArray(ids), status, childrenStatus });
    },

    setItemsDeadline(ids, deadline) {
      dispatch({ type: 'SET_ITEMS_DEADLINE', ids: castArray(ids), deadline });
    },

    setImportance(ids, importance) {
      dispatch({ type: 'SET_ITEMS_IMPORTANCE', ids: castArray(ids), importance });
    },

    commit(ids, deadline) {
      dispatch({ type: 'COMMIT_ITEMS', ids: castArray(ids), deadline });
    },

    uncommit(ids, { removeDeadline }) {
      dispatch({ type: 'UNCOMMIT_ITEMS', ids: castArray(ids), removeDeadline });
    },

    setImportanceAndDeadline(changes) {
      dispatch({ type: 'SET_ITEMS_IMPORTANCE_AND_DEADLINE', changes });
    },

    reorderItems(ids) {
      dispatch({ type: 'REORDER_ITEMS', ids });
    },

    deleteItems(ids) {
      dispatch({ type: 'DELETE_ITEMS', ids: castArray(ids) });
    },

    undeleteItems(ids) {
      dispatch({ type: 'UNDELETE_ITEMS', ids: castArray(ids) });
    },

    destroyDeletedItems() {
      dispatch({ type: 'DESTROY_DELETED_ITEMS' });
    },

    setItemsWhen(ids, when, date = null) {
      dispatch({ type: 'SET_ITEMS_WHEN', ids: castArray(ids), when, date });
    },

    addItemTag(id, tagId) {
      dispatch({ type: 'ADD_ITEM_TAG', id, tagId });
    },

    removeItemTag(id, tagId) {
      dispatch({ type: 'REMOVE_ITEM_TAG', id, tagId });
    },

    setItemTags(id, tagIds) {
      dispatch({ type: 'SET_ITEM_TAGS', id, tagIds });
    },

    moveTasksToInbox(ids) {
      dispatch({ type: 'MOVE_TASKS_TO_INBOX', ids: castArray(ids) });
    },

    moveTasksToProject(ids, projectId) {
      dispatch({ type: 'MOVE_TASKS_TO_PROJECT', ids: castArray(ids), projectId });
    },

    moveToColumn(ids, column, options = {}) {
      dispatch({
        type: 'MOVE_TO_COLUMN',
        ids: castArray(ids),
        column,
        date: options.date,
        position: options.position
      });
    },

    createTask(areaId) {
      const data = getData();
      const view = getView();

      const isInbox = view === 'inbox';
      let when: When = 'anytime';
      if (view === 'today' || view === 'someday') {
        when = view;
      }

      const projectId = typeof view === 'object' && 'project' in view ? view.project : null;
      const id = generateId('task');
      const order = keyAfterLast(data.tasks);

      // AE4: no extra tag when the project already carries the area (the to-do inherits it).
      const project = projectId ? data.projects.find(p => p.id === projectId) : undefined;
      const inherits =
        project !== undefined && !project.isDeleted && project.tagIds.includes(areaId ?? '');
      const tagIds = isAreaTag(data, areaId) && !inherits ? [areaId] : undefined;

      dispatch({ type: 'CREATE_TASK', id, order, isInbox, when, projectId, tagIds });
      return id;
    },

    createProject(areaId) {
      const data = getData();
      const id = generateId('project');
      const order = keyAfterLast(data.projects);

      const tagIds = isAreaTag(data, areaId) ? [areaId] : undefined;

      dispatch({ type: 'CREATE_PROJECT', id, order, tagIds });
      setView({ project: id });
      return id;
    },

    createTag(name) {
      const data = getData();
      const trimmed = name.trim();
      const existing = data.tags.find(
        tag => tag.name.trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (existing) {
        return existing.id;
      }

      const id = generateId('tag');
      dispatch({ type: 'CREATE_TAG', id, name });
      return id;
    },

    setTagName(id, name) {
      dispatch({ type: 'SET_TAG_NAME', id, name });
    },

    createArea(name) {
      const trimmed = name.trim();
      const existing = getData().tags.find(
        tag => tag.name.trim().toLowerCase() === trimmed.toLowerCase()
      );
      const id = existing?.id ?? generateId('tag');
      dispatch({ type: 'CREATE_AREA', id, name });
      return id;
    },

    setTagIsArea(id, isArea) {
      dispatch({ type: 'SET_TAG_IS_AREA', id, isArea });
    },

    reorderAreas(ids) {
      dispatch({ type: 'REORDER_AREAS', ids });
    },

    reorderAreaProjects(areaId, ids) {
      dispatch({ type: 'REORDER_AREA_PROJECTS', areaId, ids });
    },

    deleteTag(id) {
      dispatch({ type: 'DELETE_TAG', id });
    },

    updateTask(id, patch) {
      dispatch({ type: 'UPDATE_TASK', id, patch });
    },

    updateProject(id, patch) {
      dispatch({ type: 'UPDATE_PROJECT', id, patch });
    },

    setPreferences(patch) {
      dispatch({ type: 'SET_PREFERENCES', patch });
    }
  };
}
