// Pure `(data, action) => data` reducer porting every mutation in `../app/routes/application.js`
// (its `actions` hash) plus the pieces of `../app/services/data.js` that mutate items (the
// upcoming-to-today timer). Persistence (`item.save()` / debounced `this.save()`) is intentionally
// dropped — everything here is synchronous, in-memory, and pure so a persistence layer can be layered
// on top later.

import { differenceInCalendarDays } from 'date-fns';
import type { Item, Project, Status, Task, ThingsData, When } from '../models/types';
import { getProject, isProcessed, projectActiveTasks } from '../models/selectors';

export type TaskPatch = Partial<
  Pick<
    Task,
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
  >
>;

export type ProjectPatch = Partial<
  Pick<
    Project,
    | 'name'
    | 'notes'
    | 'order'
    | 'when'
    | 'deadline'
    | 'upcomingAt'
    | 'status'
    | 'isDeleted'
    | 'processedAt'
    | 'deletedAt'
    | 'tagIds'
  >
>;

export type Action =
  | { type: 'SET_ITEM_NAME'; id: string; name: string }
  | { type: 'SET_ITEM_NOTES'; id: string; notes: string }
  | { type: 'MARK_ITEMS_AS'; ids: string[]; status: Status; childrenStatus?: Status }
  | { type: 'SET_ITEMS_DEADLINE'; ids: string[]; deadline: Date | null }
  | { type: 'REORDER_ITEMS'; ids: string[] }
  | { type: 'DELETE_ITEMS'; ids: string[] }
  | { type: 'UNDELETE_ITEMS'; ids: string[] }
  | { type: 'DESTROY_DELETED_ITEMS' }
  | { type: 'SET_ITEMS_WHEN'; ids: string[]; when: When; date?: Date | null }
  | { type: 'ADD_ITEM_TAG'; id: string; tagId: string }
  | { type: 'REMOVE_ITEM_TAG'; id: string; tagId: string }
  | { type: 'SET_ITEM_TAGS'; id: string; tagIds: string[] }
  | { type: 'MOVE_TASKS_TO_INBOX'; ids: string[] }
  | { type: 'MOVE_TASKS_TO_PROJECT'; ids: string[]; projectId: string | null }
  | {
      type: 'CREATE_TASK';
      id: string;
      order: number;
      isInbox: boolean;
      when: When;
      projectId: string | null;
    }
  | { type: 'CREATE_PROJECT'; id: string; order: number }
  | { type: 'CREATE_TAG'; id: string; name: string }
  | { type: 'SET_TAG_NAME'; id: string; name: string }
  | { type: 'DELETE_TAG'; id: string }
  | { type: 'UPDATE_TASK'; id: string; patch: TaskPatch }
  | { type: 'UPDATE_PROJECT'; id: string; patch: ProjectPatch }
  /** Ports the `updateUpcomingItems` polling task in `../app/services/data.js`: any item whose
   * `upcomingAt` has arrived flips from "upcoming" to "today". */
  | { type: 'ADVANCE_DUE_UPCOMING_ITEMS'; now: Date };

function findItem(data: ThingsData, id: string): Item | undefined {
  return data.tasks.find(task => task.id === id) ?? data.projects.find(project => project.id === id);
}

function updateTaskById(data: ThingsData, id: string, updater: (task: Task) => Task): ThingsData {
  let changed = false;
  const tasks = data.tasks.map(task => {
    if (task.id !== id) {
      return task;
    }
    changed = true;
    return updater(task);
  });
  return changed ? { ...data, tasks } : data;
}

function updateProjectById(data: ThingsData, id: string, updater: (project: Project) => Project): ThingsData {
  let changed = false;
  const projects = data.projects.map(project => {
    if (project.id !== id) {
      return project;
    }
    changed = true;
    return updater(project);
  });
  return changed ? { ...data, projects } : data;
}

function updateItemById(data: ThingsData, id: string, updater: (item: Item) => Item): ThingsData {
  const item = findItem(data, id);
  if (!item) {
    return data;
  }

  if (item.kind === 'task') {
    return updateTaskById(data, id, task => updater(task) as Task);
  }
  return updateProjectById(data, id, project => updater(project) as Project);
}

/** `../app/routes/application.js` `updateProjectIfNeeded` */
function updateProjectIfNeeded(data: ThingsData, task: Task): ThingsData {
  const project = getProject(data, task.projectId);
  if (!project) {
    return data;
  }

  if (!isProcessed(task) && isProcessed(project)) {
    data = updateProjectById(data, project.id, p => ({ ...p, status: 'new' }));
  }

  return data;
}

/** `../app/mixins/item-model.js` `markAs`, applied to a single item. */
function markSingleItemAs(data: ThingsData, id: string, status: Status): ThingsData {
  return updateItemById(data, id, item => ({
    ...item,
    status,
    processedAt: status !== 'new' ? new Date() : item.processedAt
  }));
}

/** `../app/routes/application.js` action `markItemsAs` */
function markItemsAs(data: ThingsData, ids: string[], status: Status, childrenStatus?: Status): ThingsData {
  for (const id of ids) {
    data = markSingleItemAs(data, id, status);
    const item = findItem(data, id);
    if (!item) {
      continue;
    }

    if (item.kind === 'task' && status === 'new') {
      data = updateProjectIfNeeded(data, item);
    }

    if (item.kind === 'project' && status !== 'new') {
      const childStatus = childrenStatus ?? status;
      for (const task of projectActiveTasks(item, data)) {
        data = markSingleItemAs(data, task.id, childStatus);
      }
    }
  }

  return data;
}

/** `../app/mixins/item-model.js` `delete` */
function deleteItems(data: ThingsData, ids: string[]): ThingsData {
  for (const id of ids) {
    data = updateItemById(data, id, item => ({ ...item, isDeleted: true, deletedAt: new Date() }));
  }
  return data;
}

/** `../app/mixins/item-model.js` `undelete`, plus the route action's `updateProjectIfNeeded` follow-up. */
function undeleteItems(data: ThingsData, ids: string[]): ThingsData {
  for (const id of ids) {
    data = updateItemById(data, id, item => ({ ...item, isDeleted: false }));
    const item = findItem(data, id);
    if (item?.kind === 'task') {
      data = updateProjectIfNeeded(data, item);
    }
  }
  return data;
}

/** `../app/routes/application.js` action `setItemsWhen`, mirroring `task.setWhen`/mixin `setWhen`. */
function setItemsWhen(data: ThingsData, ids: string[], when: When, date: Date | null): ThingsData {
  for (const id of ids) {
    let item = findItem(data, id);
    if (!item) {
      continue;
    }

    if (item.isDeleted) {
      data = undeleteItems(data, [id]);
    }

    item = findItem(data, id)!;
    if (item.status === 'completed') {
      data = markItemsAs(data, [id], 'new');
    }

    data = updateItemById(data, id, current =>
      current.kind === 'task'
        ? { ...current, when, upcomingAt: date, isInbox: false }
        : { ...current, when, upcomingAt: date }
    );
  }

  return data;
}

function addTagId(tagIds: string[], tagId: string): string[] {
  return tagIds.includes(tagId) ? tagIds : [...tagIds, tagId];
}

function removeTagId(tagIds: string[], tagId: string): string[] {
  return tagIds.filter(id => id !== tagId);
}

export function reducer(data: ThingsData, action: Action): ThingsData {
  switch (action.type) {
    case 'SET_ITEM_NAME':
      return updateItemById(data, action.id, item => ({ ...item, name: action.name }));

    case 'SET_ITEM_NOTES':
      return updateItemById(data, action.id, item => ({ ...item, notes: action.notes }));

    case 'MARK_ITEMS_AS':
      return markItemsAs(data, action.ids, action.status, action.childrenStatus);

    case 'SET_ITEMS_DEADLINE':
      return action.ids.reduce(
        (acc, id) => updateItemById(acc, id, item => ({ ...item, deadline: action.deadline })),
        data
      );

    case 'REORDER_ITEMS':
      return action.ids.reduce((acc, id, order) => {
        const item = findItem(acc, id);
        if (!item || item.order === order) {
          return acc;
        }
        return updateItemById(acc, id, current => ({ ...current, order }));
      }, data);

    case 'DELETE_ITEMS':
      return deleteItems(data, action.ids);

    case 'UNDELETE_ITEMS':
      return undeleteItems(data, action.ids);

    case 'DESTROY_DELETED_ITEMS': {
      const deletedProjectIds = new Set(data.projects.filter(p => p.isDeleted).map(p => p.id));
      const tasks = data.tasks.filter(
        task => !task.isDeleted && !(task.projectId && deletedProjectIds.has(task.projectId))
      );
      const projects = data.projects.filter(project => !project.isDeleted);
      return { ...data, tasks, projects };
    }

    case 'SET_ITEMS_WHEN':
      return setItemsWhen(data, action.ids, action.when, action.date ?? null);

    case 'ADD_ITEM_TAG':
      return updateItemById(data, action.id, item => ({ ...item, tagIds: addTagId(item.tagIds, action.tagId) }));

    case 'REMOVE_ITEM_TAG':
      return updateItemById(data, action.id, item => ({
        ...item,
        tagIds: removeTagId(item.tagIds, action.tagId)
      }));

    case 'SET_ITEM_TAGS':
      return updateItemById(data, action.id, item => ({ ...item, tagIds: [...action.tagIds] }));

    case 'MOVE_TASKS_TO_INBOX':
      return action.ids.reduce(
        (acc, id) =>
          updateTaskById(acc, id, task => ({ ...task, isInbox: true, when: 'anytime', projectId: null })),
        data
      );

    case 'MOVE_TASKS_TO_PROJECT':
      return action.ids.reduce((acc, id) => {
        const lastTask = acc.tasks
          .filter(task => task.projectId === action.projectId)
          .reduce<Task | null>((last, task) => (!last || task.order > last.order ? task : last), null);
        const order = lastTask ? lastTask.order + 1 : 0;

        return updateTaskById(acc, id, task => ({
          ...task,
          projectId: action.projectId,
          isInbox: false,
          order: action.projectId ? order : task.order
        }));
      }, data);

    case 'CREATE_TASK': {
      const task: Task = {
        id: action.id,
        kind: 'task',
        name: '',
        notes: '',
        order: action.order,
        status: 'new',
        when: action.when,
        isDeleted: false,
        deadline: null,
        upcomingAt: null,
        processedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        tagIds: [],
        subtasks: [],
        isInbox: action.isInbox,
        projectId: action.projectId
      };

      let next: ThingsData = { ...data, tasks: [...data.tasks, task] };
      if (action.projectId) {
        const project = getProject(next, action.projectId);
        if (project && isProcessed(project)) {
          next = updateProjectById(next, action.projectId, p => ({ ...p, status: 'new' }));
        }
      }
      return next;
    }

    case 'CREATE_PROJECT': {
      const project: Project = {
        id: action.id,
        kind: 'project',
        name: '',
        notes: '',
        order: action.order,
        status: 'new',
        when: 'anytime',
        isDeleted: false,
        deadline: null,
        upcomingAt: null,
        processedAt: null,
        deletedAt: null,
        createdAt: new Date(),
        tagIds: []
      };
      return { ...data, projects: [...data.projects, project] };
    }

    case 'CREATE_TAG':
      return { ...data, tags: [...data.tags, { id: action.id, name: action.name }] };

    case 'SET_TAG_NAME':
      return { ...data, tags: data.tags.map(tag => (tag.id === action.id ? { ...tag, name: action.name } : tag)) };

    case 'DELETE_TAG':
      return {
        tags: data.tags.filter(tag => tag.id !== action.id),
        tasks: data.tasks.map(task => ({ ...task, tagIds: removeTagId(task.tagIds, action.id) })),
        projects: data.projects.map(project => ({ ...project, tagIds: removeTagId(project.tagIds, action.id) }))
      };

    case 'UPDATE_TASK':
      return updateTaskById(data, action.id, task => ({ ...task, ...action.patch }));

    case 'UPDATE_PROJECT':
      return updateProjectById(data, action.id, project => ({ ...project, ...action.patch }));

    case 'ADVANCE_DUE_UPCOMING_ITEMS': {
      const isDue = (item: Item) =>
        item.when === 'upcoming'
        && item.upcomingAt !== null
        && differenceInCalendarDays(item.upcomingAt, action.now) <= 0;

      const tasks = data.tasks.map(task =>
        isDue(task) ? { ...task, when: 'today' as const, upcomingAt: null, isInbox: false } : task
      );
      const projects = data.projects.map(project =>
        isDue(project) ? { ...project, when: 'today' as const, upcomingAt: null } : project
      );

      return { ...data, tasks, projects };
    }

    default:
      return data;
  }
}
