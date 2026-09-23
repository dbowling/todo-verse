// Binds the pure `reducer` to a `dispatch` function and exposes it as the named action-methods
// described in `../app/routes/application.js` (`this.send('...')`) — this is what `useThings().actions`
// returns. Items are addressed by id everywhere (never by object reference).

import type { Dispatch } from 'react';
import type { Project, Status, Task, ThingsData, View, When } from '../models/types';
import { generateId } from './id';
import type { Action, ProjectPatch, TaskPatch } from './reducer';

export interface ThingsActions {
  setItemName(id: string, name: string): void;
  setItemNotes(id: string, notes: string): void;
  markItemsAs(ids: string | string[], status: Status, childrenStatus?: Status): void;
  setItemsDeadline(ids: string | string[], deadline: Date | null): void;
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
  /** Creates a task using the current `view` to seed `isInbox`/`when`/`projectId`, as the Ember
   * `createTask` route action did with `router.currentRouteName`. Returns the new task's id. */
  createTask(): string;
  /** Creates a project and switches `view` to it, mirroring `transitionTo('project', project)`. */
  createProject(): string;
  createTag(name: string): string;
  setTagName(id: string, name: string): void;
  deleteTag(id: string): void;
  updateTask(id: string, patch: TaskPatch): void;
  updateProject(id: string, patch: ProjectPatch): void;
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

    createTask() {
      const data = getData();
      const view = getView();

      const isInbox = view === 'inbox';
      let when: When = 'anytime';
      if (view === 'today' || view === 'someday') {
        when = view;
      }

      const projectId = typeof view === 'object' ? view.project : null;
      const id = generateId('task');
      const lastTask = data.tasks.reduce<Task | null>(
        (last, task) => (!last || task.order > last.order ? task : last),
        null
      );
      const order = lastTask ? lastTask.order + 1 : 0;

      dispatch({ type: 'CREATE_TASK', id, order, isInbox, when, projectId });
      return id;
    },

    createProject() {
      const data = getData();
      const id = generateId('project');
      const lastProject = data.projects.reduce<Project | null>(
        (last, project) => (!last || project.order > last.order ? project : last),
        null
      );
      const order = lastProject ? lastProject.order + 1 : 0;

      dispatch({ type: 'CREATE_PROJECT', id, order });
      setView({ project: id });
      return id;
    },

    createTag(name) {
      const id = generateId('tag');
      dispatch({ type: 'CREATE_TAG', id, name });
      return id;
    },

    setTagName(id, name) {
      dispatch({ type: 'SET_TAG_NAME', id, name });
    },

    deleteTag(id) {
      dispatch({ type: 'DELETE_TAG', id });
    },

    updateTask(id, patch) {
      dispatch({ type: 'UPDATE_TASK', id, patch });
    },

    updateProject(id, patch) {
      dispatch({ type: 'UPDATE_PROJECT', id, patch });
    }
  };
}
