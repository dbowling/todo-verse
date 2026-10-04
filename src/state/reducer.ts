// Pure `(data, action) => data` reducer porting every mutation in `../app/routes/application.js`
// (its `actions` hash). Persistence (`item.save()` / debounced `this.save()`) is intentionally
// dropped — everything here is synchronous, in-memory, and pure so a persistence layer (see
// `ThingsProvider`'s `onLocalChange`/`sync`) can be layered on top. The upcoming-to-today "timer" from
// `../app/services/data.js` is gone too: that bucket is now derived at read time (`models/selectors.ts`'s
// `isToday`/`isUpcoming`/`effectiveWhen`, given `now`) instead of being written back into the record.

import type { Item, Project, Status, Tag, Task, ThingsData, When } from '../models/types';
import { getProject, isProcessed, projectActiveTasks } from '../models/selectors';
import { keyAfterLast, reorderKeys } from '../models/order';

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
      order: string;
      isInbox: boolean;
      when: When;
      projectId: string | null;
    }
  | { type: 'CREATE_PROJECT'; id: string; order: string }
  /** Inserts a fully specified task (the caller supplies the id, `order`, `createdAt`, everything). Ignored
   * when the id isn't a valid item id or is already taken. A LOCAL action: `onLocalChange` emits a `create`
   * for it. Used by the Apple Reminders bridge to import with the original creation date. */
  | { type: 'ADD_TASK'; task: Task }
  /** `ADD_TASK`'s counterpart for a project. */
  | { type: 'ADD_PROJECT'; project: Project }
  | { type: 'CREATE_TAG'; id: string; name: string }
  | { type: 'SET_TAG_NAME'; id: string; name: string }
  | { type: 'DELETE_TAG'; id: string }
  | { type: 'UPDATE_TASK'; id: string; patch: TaskPatch }
  | { type: 'UPDATE_PROJECT'; id: string; patch: ProjectPatch }
  // --- Sync (see `src/state/diff.ts` / `ThingsProvider`'s `onLocalChange` + `sync`) ---------------
  /** Insert-or-replace-by-id a record that arrived from another device/the backend. */
  | { type: 'APPLY_REMOTE_UPSERT'; collection: 'tasks'; record: Task }
  | { type: 'APPLY_REMOTE_UPSERT'; collection: 'projects'; record: Project }
  | { type: 'APPLY_REMOTE_UPSERT'; collection: 'tags'; record: Tag }
  /** A record was deleted on another device/the backend. Mirrors cascade-delete for a project (its
   * tasks go too) and tag cleanup (stripped from every `tagIds`) so it matches `DESTROY_DELETED_ITEMS`
   * / `DELETE_TAG`'s local behavior. */
  | { type: 'APPLY_REMOTE_DELETE'; collection: 'tasks' | 'projects' | 'tags'; id: string }
  /** Full resync after a reconnect refetch. */
  | { type: 'REPLACE_ALL'; data: ThingsData }
  /** Two devices created a tag with the same name while offline: fold `fromId` into `toId` everywhere
   * it's referenced and drop the `fromId` tag record. */
  | { type: 'MERGE_TAG'; fromId: string; toId: string };

/** Action types that originate from a remote adapter (see `ThingsProvider`'s `sync` handle) rather than
 * a local user action. `onLocalChange` must not fire for these — an adapter applying a change it just
 * received over the wire must never diff/re-send it back out (echo). */
export const REMOTE_ACTION_TYPES: ReadonlySet<Action['type']> = new Set([
  'APPLY_REMOTE_UPSERT',
  'APPLY_REMOTE_DELETE',
  'REPLACE_ALL',
  'MERGE_TAG'
]);

/** The id format every record uses: 15 characters from `[a-z0-9]` (`generateId`, PocketBase's own format). */
const ITEM_ID_PATTERN = /^[a-z0-9]{15}$/;

function findItem(data: ThingsData, id: string): Item | undefined {
  return (
    data.tasks.find(task => task.id === id) ?? data.projects.find(project => project.id === id)
  );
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

function updateProjectById(
  data: ThingsData,
  id: string,
  updater: (project: Project) => Project
): ThingsData {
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
function markItemsAs(
  data: ThingsData,
  ids: string[],
  status: Status,
  childrenStatus?: Status
): ThingsData {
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

    case 'REORDER_ITEMS': {
      const items = action.ids
        .map(id => findItem(data, id))
        .filter((item): item is Item => item !== undefined);
      const changes = reorderKeys(items);
      return changes.reduce(
        (acc, change) =>
          updateItemById(acc, change.id, current => ({ ...current, order: change.order })),
        data
      );
    }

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
      return updateItemById(data, action.id, item => ({
        ...item,
        tagIds: addTagId(item.tagIds, action.tagId)
      }));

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
          updateTaskById(acc, id, task => ({
            ...task,
            isInbox: true,
            when: 'anytime',
            projectId: null
          })),
        data
      );

    case 'MOVE_TASKS_TO_PROJECT':
      return action.ids.reduce((acc, id) => {
        const projectTasks = acc.tasks.filter(task => task.projectId === action.projectId);
        const order = action.projectId ? keyAfterLast(projectTasks) : null;

        return updateTaskById(acc, id, task => ({
          ...task,
          projectId: action.projectId,
          isInbox: false,
          order: order ?? task.order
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

    case 'ADD_TASK': {
      const { task } = action;
      if (!ITEM_ID_PATTERN.test(task.id) || data.tasks.some(existing => existing.id === task.id)) {
        return data;
      }
      let next: ThingsData = { ...data, tasks: [...data.tasks, task] };
      // Same rule as `CREATE_TASK` (DATA_MODEL.md §3.2): an active task in a processed project reopens it.
      if (task.projectId && task.status === 'new' && !task.isDeleted) {
        const project = getProject(next, task.projectId);
        if (project && isProcessed(project)) {
          next = updateProjectById(next, task.projectId, p => ({ ...p, status: 'new' }));
        }
      }
      return next;
    }

    case 'ADD_PROJECT': {
      const { project } = action;
      if (
        !ITEM_ID_PATTERN.test(project.id) ||
        data.projects.some(existing => existing.id === project.id)
      ) {
        return data;
      }
      return { ...data, projects: [...data.projects, project] };
    }

    case 'CREATE_TAG':
      return { ...data, tags: [...data.tags, { id: action.id, name: action.name }] };

    case 'SET_TAG_NAME':
      return {
        ...data,
        tags: data.tags.map(tag => (tag.id === action.id ? { ...tag, name: action.name } : tag))
      };

    case 'DELETE_TAG':
      return {
        tags: data.tags.filter(tag => tag.id !== action.id),
        tasks: data.tasks.map(task => ({ ...task, tagIds: removeTagId(task.tagIds, action.id) })),
        projects: data.projects.map(project => ({
          ...project,
          tagIds: removeTagId(project.tagIds, action.id)
        }))
      };

    case 'UPDATE_TASK':
      return updateTaskById(data, action.id, task => ({ ...task, ...action.patch }));

    case 'UPDATE_PROJECT':
      return updateProjectById(data, action.id, project => ({ ...project, ...action.patch }));

    case 'APPLY_REMOTE_UPSERT': {
      if (action.collection === 'tasks') {
        const record = action.record;
        const exists = data.tasks.some(task => task.id === record.id);
        return {
          ...data,
          tasks: exists
            ? data.tasks.map(task => (task.id === record.id ? record : task))
            : [...data.tasks, record]
        };
      }

      if (action.collection === 'projects') {
        const record = action.record;
        const exists = data.projects.some(project => project.id === record.id);
        return {
          ...data,
          projects: exists
            ? data.projects.map(project => (project.id === record.id ? record : project))
            : [...data.projects, record]
        };
      }

      const record = action.record;
      const exists = data.tags.some(tag => tag.id === record.id);
      return {
        ...data,
        tags: exists
          ? data.tags.map(tag => (tag.id === record.id ? record : tag))
          : [...data.tags, record]
      };
    }

    case 'APPLY_REMOTE_DELETE': {
      if (action.collection === 'tasks') {
        return { ...data, tasks: data.tasks.filter(task => task.id !== action.id) };
      }

      if (action.collection === 'projects') {
        // Mirrors `DESTROY_DELETED_ITEMS`/the `tasks.project` cascadeDelete: removing a project removes
        // its tasks too.
        return {
          ...data,
          projects: data.projects.filter(project => project.id !== action.id),
          tasks: data.tasks.filter(task => task.projectId !== action.id)
        };
      }

      return {
        tags: data.tags.filter(tag => tag.id !== action.id),
        tasks: data.tasks.map(task => ({ ...task, tagIds: removeTagId(task.tagIds, action.id) })),
        projects: data.projects.map(project => ({
          ...project,
          tagIds: removeTagId(project.tagIds, action.id)
        }))
      };
    }

    case 'REPLACE_ALL':
      return action.data;

    case 'MERGE_TAG': {
      const replace = (tagIds: string[]): string[] => {
        if (!tagIds.includes(action.fromId)) {
          return tagIds;
        }
        const withoutFrom = tagIds.filter(id => id !== action.fromId);
        return withoutFrom.includes(action.toId) ? withoutFrom : [...withoutFrom, action.toId];
      };

      return {
        tags: data.tags.filter(tag => tag.id !== action.fromId),
        tasks: data.tasks.map(task => ({ ...task, tagIds: replace(task.tagIds) })),
        projects: data.projects.map(project => ({ ...project, tagIds: replace(project.tagIds) }))
      };
    }

    default:
      return data;
  }
}
