// Pure `(data, action) => data` reducer porting every mutation in `../app/routes/application.js`
// (its `actions` hash). Persistence (`item.save()` / debounced `this.save()`) is intentionally
// dropped — everything here is synchronous, in-memory, and pure so a persistence layer (see
// `ThingsProvider`'s `onLocalChange`/`sync`) can be layered on top. The upcoming-to-today "timer" from
// `../app/services/data.js` is gone too: that bucket is now derived at read time (`models/selectors.ts`'s
// `isToday`/`isUpcoming`/`effectiveWhen`, given `now`) instead of being written back into the record.

import type {
  Importance,
  Item,
  Project,
  Status,
  Tag,
  Task,
  ThingsData,
  UserSettings,
  When
} from '../models/types';
import type { Collection } from './diff';
import { USER_SETTINGS_FIELD_KEYS } from './fieldDiff';
import { getProject, isProcessed, projectActiveTasks } from '../models/selectors';
import { compareOrder, keyAfterLast, keysBetween, reorderKeys } from '../models/order';

/** The board columns `moveToColumn` (K5, KB16) can target — everything `resolveDrop`'s board-facing
 * effects (`moveToInbox`/`setWhen`/`complete`) cover. Mirrors `KanbanColumn.tsx`'s `BoardColumnId`
 * (`'logbook'`'s `DropTarget` is this reducer's `'done'`), kept as a separate literal union here rather
 * than imported so `src/state` doesn't depend on `src/components`. */
export type MoveToColumnTarget = 'inbox' | 'today' | 'anytime' | 'someday' | 'upcoming' | 'done';

/** A board drop's position (K5, KB16): the neighbours it landed between in the target column. Either or
 * both may be omitted — no `afterId` means "at the top", no `beforeId` means "at the bottom/appended". */
export interface MoveToColumnPosition {
  beforeId?: string | null;
  afterId?: string | null;
}

export type TaskPatch = Partial<
  Pick<
    Task,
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
    | 'importance'
    | 'upcomingAt'
    | 'status'
    | 'isDeleted'
    | 'processedAt'
    | 'deletedAt'
    | 'tagIds'
  >
>;

/** E6 (VIEWS_SPEC.md §2.4): one item's part of a matrix drop. A field that is absent is left alone;
 * `importance: null` and `deadline: null` are values (undecided / no deadline), not "unchanged". */
export interface ItemImportanceChange {
  id: string;
  importance?: Importance;
  deadline?: Date | null;
}

export type Action =
  | { type: 'SET_ITEM_NAME'; id: string; name: string }
  | { type: 'SET_ITEM_NOTES'; id: string; notes: string }
  | { type: 'MARK_ITEMS_AS'; ids: string[]; status: Status; childrenStatus?: Status }
  | { type: 'SET_ITEMS_DEADLINE'; ids: string[]; deadline: Date | null }
  /** E4 (VIEWS_SPEC.md §2.2/§2.4). `importance: null` means "undecided" **on purpose** (EM3): a drop into
   * the matrix's Unsorted tray sends it, and it must not be treated as "no change" or as `notImportant`. */
  | { type: 'SET_ITEMS_IMPORTANCE'; ids: string[]; importance: Importance }
  /** E4 (§2.5): marks items committed. A commitment needs a deadline: an item that has none is skipped
   * unless `deadline` is given, in which case it fills in the missing deadline in the same step (one
   * record update). */
  | { type: 'COMMIT_ITEMS'; ids: string[]; deadline?: Date }
  /** E4 (§2.5, EM15): back to `important` (still important, no longer a promise), and the deadline goes
   * too when `removeDeadline` — in the same step. */
  | { type: 'UNCOMMIT_ITEMS'; ids: string[]; removeDeadline: boolean }
  /** E6 (§2.4): what a matrix drop does to several items in one step — each item's importance and/or
   * deadline changes together, so each record syncs as one update (a drop that also needs a date updates
   * one record with both fields). Ids that don't exist are skipped. Unlike `COMMIT_ITEMS` it does not
   * enforce "committed needs a deadline": the drop planner (`planMatrixDrop`) never clears the deadline of an
   * item that stays committed. */
  | { type: 'SET_ITEMS_IMPORTANCE_AND_DEADLINE'; changes: ItemImportanceChange[] }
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
  /** K5 (VIEWS_SPEC.md §1.3/§1.10, KB16): the board's positioned drop — applies the same schedule/status
   * effect `resolveDrop`/`executeDrop` would for `column` (KB6: the board uses the sidebar's drop rules)
   * *and* sets the moved items' `order` between `position`'s neighbours, in this one action/one `data`
   * transition (so `ThingsProvider`'s `onLocalChange` diffs and syncs one record per moved item, not
   * two). `date` is only meaningful for `column: 'upcoming'`. */
  | {
      type: 'MOVE_TO_COLUMN';
      ids: string[];
      column: MoveToColumnTarget;
      date?: Date | null;
      position?: MoveToColumnPosition;
    }
  | {
      type: 'CREATE_TASK';
      id: string;
      order: string;
      isInbox: boolean;
      when: When;
      projectId: string | null;
      /** AF6 (AO7, AE4): the focused area's tag, set by the action only when the to-do would not already
       * inherit it. Part of the same create, so it is still one record. */
      tagIds?: string[];
    }
  | {
      type: 'CREATE_PROJECT';
      id: string;
      order: string;
      /** AF6 (AO7): the focused area's tag; the project's `areaOrder` key for it is set in the same create. */
      tagIds?: string[];
    }
  | { type: 'CREATE_TAG'; id: string; name: string }
  | { type: 'SET_TAG_NAME'; id: string; name: string }
  /** AF1 (AREAS_AND_OKRS.md §3.6): a new area. A tag with the same trimmed, case-insensitive name is
   * promoted instead (tag names are unique on the server), and `id` is then unused. One tag record. */
  | { type: 'CREATE_AREA'; id: string; name: string }
  /** AF1: promote (`isArea: true`, keys for the area and its projects) or demote (`isArea: false`,
   * `areaOrder: null`; projects keep their entries so a re-promote reuses them). */
  | { type: 'SET_TAG_IS_AREA'; id: string; isArea: boolean }
  /** AF1: `ids` are the area tags in their new displayed order. One drag changes one tag. */
  | { type: 'REORDER_AREAS'; ids: string[] }
  /** AF1: `ids` are one area group's projects in their new order. One drag changes one project's
   * `areaOrder[areaId]` and no other group. */
  | { type: 'REORDER_AREA_PROJECTS'; areaId: string; ids: string[] }
  | { type: 'DELETE_TAG'; id: string }
  | { type: 'UPDATE_TASK'; id: string; patch: TaskPatch }
  | { type: 'UPDATE_PROJECT'; id: string; patch: ProjectPatch }
  /** PREFERENCES.md §5.1: sets some preferences; a field set to `null` goes back to the default (PE2). A
   * patch that changes nothing is a no-op, so it syncs nothing. */
  | { type: 'SET_PREFERENCES'; patch: Partial<UserSettings> }
  // --- Sync (see `src/state/diff.ts` / `ThingsProvider`'s `onLocalChange` + `sync`) ---------------
  /** Insert-or-replace-by-id a record that arrived from another device/the backend. */
  | { type: 'APPLY_REMOTE_UPSERT'; collection: 'tasks'; record: Task }
  | { type: 'APPLY_REMOTE_UPSERT'; collection: 'projects'; record: Project }
  | { type: 'APPLY_REMOTE_UPSERT'; collection: 'tags'; record: Tag }
  /** The singleton replaces `data.settings` (PREFERENCES.md §5.1). */
  | { type: 'APPLY_REMOTE_UPSERT'; collection: 'user_settings'; record: UserSettings }
  /** A record was deleted on another device/the backend. Mirrors cascade-delete for a project (its
   * tasks go too) and tag cleanup (stripped from every `tagIds`) so it matches `DESTROY_DELETED_ITEMS`
   * / `DELETE_TAG`'s local behavior. `user_settings` is never deleted (PE6), so a delete for it is
   * ignored. */
  | { type: 'APPLY_REMOTE_DELETE'; collection: Collection; id: string }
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

/** K11 (DATA_MODEL.md §3.1, KB12, app-wide): `upcomingAt` is cleared only by a move to somewhere
 * *stricter* than Upcoming (Today, Inbox) — Anytime and Someday keep it (hidden, never shown outside
 * Upcoming — see the selectors gating every `upcomingAt` display on `isTaskShownInUpcoming`/
 * `isProjectShownInUpcoming` or their project-view equivalents), so rescheduling back into Upcoming can
 * preselect it (`resolveDrop`'s `pickDate.selectedDate`). */
function nextUpcomingAt(current: Item, when: When, date: Date | null): Date | null {
  if (when === 'upcoming') {
    return date;
  }
  if (when === 'today') {
    return null;
  }
  return current.upcomingAt;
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
    // K5 (DATA_MODEL.md §3.1, KB15): reopens a canceled item too, not only a completed one.
    if (isProcessed(item)) {
      data = markItemsAs(data, [id], 'new');
    }

    data = updateItemById(data, id, current => {
      const upcomingAt = nextUpcomingAt(current, when, date);
      return current.kind === 'task'
        ? { ...current, when, upcomingAt, isInbox: false }
        : { ...current, when, upcomingAt };
    });
  }

  return data;
}

/** `../app/routes/application.js` action `moveTasksToInbox`, factored out so `MOVE_TO_COLUMN` (K5) can
 * reuse it as one of `moveToColumn`'s per-column effects, alongside the `MOVE_TASKS_TO_INBOX` case. */
function moveTasksToInboxData(data: ThingsData, ids: string[]): ThingsData {
  // K11 (DATA_MODEL.md §3.1, KB12): moving to the Inbox is stricter than Upcoming, so it clears a
  // kept `upcomingAt` too (same rule as `setItemsWhen(..., 'today')`).
  // K5 (DATA_MODEL.md §3.1/§3.2, KB15): also reopens a processed (completed or canceled) task —
  // `status` back to `new`, `processedAt` kept — same as `setItemsWhen`. `projectId` is cleared in
  // this same update, so there's no stale project left to reopen via `updateProjectIfNeeded`.
  return ids.reduce(
    (acc, id) =>
      updateTaskById(acc, id, task => ({
        ...task,
        isInbox: true,
        when: 'anytime',
        upcomingAt: null,
        projectId: null,
        status: 'new'
      })),
    data
  );
}

/** K5 (DATA_MODEL.md §3.3, KB16): places `ids` between `position`'s neighbours' current `order` keys,
 * keeping the dragged ids' own relative order — `keysBetween`'s general form of `keyAfterLast`. A no-op
 * (existing `order` kept) when `position` is omitted, e.g. a plain (non-positioned) board drop. */
function applyOrderPosition(
  data: ThingsData,
  ids: string[],
  position: MoveToColumnPosition | undefined
): ThingsData {
  if (!position) {
    return data;
  }

  const prevKey = position.afterId ? (findItem(data, position.afterId)?.order ?? null) : null;
  const nextKey = position.beforeId ? (findItem(data, position.beforeId)?.order ?? null) : null;
  const keys = keysBetween(prevKey, nextKey, ids.length);

  return ids.reduce(
    (acc, id, index) => updateItemById(acc, id, item => ({ ...item, order: keys[index] })),
    data
  );
}

/** K5 (VIEWS_SPEC.md §1.3/§1.10, KB16): the board's positioned drop. Applies the same effect
 * `resolveDrop`/`executeDrop` would for `column` (KB6: the board uses the sidebar's drop rules — `column`
 * here is exactly one of those targets, `'logbook'` renamed `'done'`) and, in the same pass, sets the
 * moved items' `order` between `position`'s neighbours (`applyOrderPosition`) — the reducer case this
 * backs (`MOVE_TO_COLUMN`) returns one new `data` snapshot, so it's still one write per moved record. */
function moveToColumn(
  data: ThingsData,
  ids: string[],
  column: MoveToColumnTarget,
  date: Date | null,
  position: MoveToColumnPosition | undefined
): ThingsData {
  switch (column) {
    case 'inbox':
      data = moveTasksToInboxData(data, ids);
      break;
    case 'today':
    case 'anytime':
    case 'someday':
      data = setItemsWhen(data, ids, column, null);
      break;
    case 'upcoming':
      data = setItemsWhen(data, ids, 'upcoming', date);
      break;
    case 'done':
      // VIEWS_SPEC.md §1.3: Done sorts by `processedAt`, not reorderable — a position is never applied.
      return markItemsAs(data, ids, 'completed');
  }

  return applyOrderPosition(data, ids, position);
}

function addTagId(tagIds: string[], tagId: string): string[] {
  return tagIds.includes(tagId) ? tagIds : [...tagIds, tagId];
}

function removeTagId(tagIds: string[], tagId: string): string[] {
  return tagIds.filter(id => id !== tagId);
}

// --- Areas (AF1, AREAS_AND_OKRS.md §3.6) ------------------------------------------------------------------

/** The area tags as `Ordered` (their `areaOrder` as the key). An area with no key (it should not happen)
 * is left out rather than given a made-up one. */
function areaTagsOrdered(data: ThingsData): Array<{ id: string; order: string }> {
  return data.tags.flatMap(tag =>
    tag.isArea && tag.areaOrder !== null ? [{ id: tag.id, order: tag.areaOrder }] : []
  );
}

/** One area group's projects as `Ordered`, keyed by `areaOrder[areaId]`. A project with no entry for the
 * area is not in the group (an entry outlives its tag, so membership is the entry, not `tagIds`). */
function areaGroup(projects: Project[], areaId: string): Array<{ id: string; order: string }> {
  return projects.flatMap(project =>
    project.areaOrder[areaId] !== undefined
      ? [{ id: project.id, order: project.areaOrder[areaId] }]
      : []
  );
}

/** `project` with a key appended to the area group for each of its area tags that has none yet (a project
 * that gains an area tag, §3.6). Returns `project` itself when nothing is missing. Entries that already
 * exist are kept, so a tag removed and added again gets its old place back. */
function withMissingAreaKeys(data: ThingsData, project: Project): Project {
  let areaOrder = project.areaOrder;
  for (const tag of data.tags) {
    if (!tag.isArea || !project.tagIds.includes(tag.id) || areaOrder[tag.id] !== undefined) {
      continue;
    }
    const others = data.projects.filter(other => other.id !== project.id);
    areaOrder = { ...areaOrder, [tag.id]: keyAfterLast(areaGroup(others, tag.id)) };
  }
  return areaOrder === project.areaOrder ? project : { ...project, areaOrder };
}

/** After an item's tags changed: a project gets keys for the areas it gained; a task has no `areaOrder`. */
function withAreaKeysIfProject(data: ThingsData, id: string): ThingsData {
  return updateProjectById(data, id, project => withMissingAreaKeys(data, project));
}

function promoteTagToArea(data: ThingsData, tagId: string): ThingsData {
  const tag = data.tags.find(t => t.id === tagId);
  if (!tag || tag.isArea) {
    return data;
  }
  const areaOrder = keyAfterLast(areaTagsOrdered(data));
  const tags = data.tags.map(t => (t.id === tagId ? { ...t, isArea: true, areaOrder } : t));

  // Every project carrying the tag that has no key yet gets one, after the group's current last key, in the
  // projects' current `order` (a one-time change of N record updates). Existing entries are kept.
  const carriers = data.projects
    .filter(project => project.tagIds.includes(tagId) && project.areaOrder[tagId] === undefined)
    .sort(compareOrder);
  let lastKey = keyAfterLast(areaGroup(data.projects, tagId));
  const newKeys = new Map<string, string>();
  for (const project of carriers) {
    newKeys.set(project.id, lastKey);
    lastKey = keyAfterLast([{ id: project.id, order: lastKey }]);
  }
  const projects = data.projects.map(project =>
    newKeys.has(project.id)
      ? { ...project, areaOrder: { ...project.areaOrder, [tagId]: newKeys.get(project.id)! } }
      : project
  );
  return { ...data, tags, projects };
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

    case 'SET_ITEMS_IMPORTANCE':
      return action.ids.reduce(
        (acc, id) => updateItemById(acc, id, item => ({ ...item, importance: action.importance })),
        data
      );

    case 'SET_ITEMS_IMPORTANCE_AND_DEADLINE':
      return action.changes.reduce(
        (acc, change) =>
          updateItemById(acc, change.id, item => ({
            ...item,
            importance: change.importance === undefined ? item.importance : change.importance,
            deadline: change.deadline === undefined ? item.deadline : change.deadline
          })),
        data
      );

    case 'COMMIT_ITEMS': {
      // Refusal (§2.2, a commitment needs a deadline): an item with no deadline, and none passed to fill
      // it, is skipped and left exactly as it was. A passed `deadline` only fills in a missing one — an
      // item that already has a deadline keeps it. Nothing to do at all returns `data` itself.
      const ids = action.ids.filter(id => {
        const item = findItem(data, id);
        return item !== undefined && (item.deadline ?? action.deadline ?? null) !== null;
      });
      return ids.reduce(
        (acc, id) =>
          updateItemById(acc, id, item => ({
            ...item,
            importance: 'committed',
            deadline: item.deadline ?? action.deadline ?? null
          })),
        data
      );
    }

    case 'UNCOMMIT_ITEMS': {
      // Only committed items are uncommitted; anything else is left alone (no accidental promotion of an
      // undecided item to `important`).
      const ids = action.ids.filter(id => findItem(data, id)?.importance === 'committed');
      return ids.reduce(
        (acc, id) =>
          updateItemById(acc, id, item => ({
            ...item,
            importance: 'important',
            deadline: action.removeDeadline ? null : item.deadline
          })),
        data
      );
    }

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
      return withAreaKeysIfProject(
        updateItemById(data, action.id, item => ({
          ...item,
          tagIds: addTagId(item.tagIds, action.tagId)
        })),
        action.id
      );

    case 'REMOVE_ITEM_TAG':
      return updateItemById(data, action.id, item => ({
        ...item,
        tagIds: removeTagId(item.tagIds, action.tagId)
      }));

    case 'SET_ITEM_TAGS':
      return withAreaKeysIfProject(
        updateItemById(data, action.id, item => ({ ...item, tagIds: [...action.tagIds] })),
        action.id
      );

    case 'MOVE_TASKS_TO_INBOX':
      return moveTasksToInboxData(data, action.ids);

    case 'MOVE_TO_COLUMN':
      return moveToColumn(data, action.ids, action.column, action.date ?? null, action.position);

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
        importance: null, // undecided on purpose (EM3): every new item starts in the matrix's Unsorted tray
        createdAt: new Date(),
        tagIds: action.tagIds ?? [],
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
        importance: null, // undecided on purpose (EM3), as for a new task
        createdAt: new Date(),
        tagIds: action.tagIds ?? [],
        areaOrder: {} // a project with no tags is in no area group yet
      };
      // AF6: a project created with an area tag gets its key in that group, after the others (§3.6).
      return {
        ...data,
        projects: [...data.projects, withMissingAreaKeys(data, project)]
      };
    }

    case 'CREATE_TAG':
      return {
        ...data,
        tags: [...data.tags, { id: action.id, name: action.name, isArea: false, areaOrder: null }]
      };

    case 'CREATE_AREA': {
      const trimmed = action.name.trim().toLowerCase();
      const existing = data.tags.find(tag => tag.name.trim().toLowerCase() === trimmed);
      if (existing) {
        return promoteTagToArea(data, existing.id);
      }
      const areaOrder = keyAfterLast(areaTagsOrdered(data));
      return {
        ...data,
        tags: [...data.tags, { id: action.id, name: action.name, isArea: true, areaOrder }]
      };
    }

    case 'SET_TAG_IS_AREA':
      if (action.isArea) {
        return promoteTagToArea(data, action.id);
      }
      return {
        ...data,
        tags: data.tags.map(tag =>
          tag.id === action.id && tag.isArea ? { ...tag, isArea: false, areaOrder: null } : tag
        )
      };

    case 'REORDER_AREAS': {
      const areas = action.ids.flatMap(id => {
        const tag = data.tags.find(t => t.id === id);
        return tag && tag.isArea && tag.areaOrder !== null ? [{ id, order: tag.areaOrder }] : [];
      });
      const changes = new Map(reorderKeys(areas).map(change => [change.id, change.order]));
      if (changes.size === 0) {
        return data;
      }
      return {
        ...data,
        tags: data.tags.map(tag =>
          changes.has(tag.id) ? { ...tag, areaOrder: changes.get(tag.id)! } : tag
        )
      };
    }

    case 'REORDER_AREA_PROJECTS': {
      // AF4: `ids` is the group as the sidebar shows it. A project carrying the area tag with no
      // `areaOrder[areaId]` entry (after a tag merge, or a tag another device added before it was promoted)
      // is first given a key after the group's last one, in displayed order, so it can be dragged; that
      // healing writes extra records only while keys are missing. A normal drag stays one record.
      const keyed = new Map<string, string>();
      const keyless: string[] = [];
      for (const id of action.ids) {
        const project = data.projects.find(p => p.id === id);
        if (!project) {
          continue;
        }
        const order = project.areaOrder[action.areaId];
        if (order !== undefined) {
          keyed.set(id, order);
        } else if (project.tagIds.includes(action.areaId)) {
          keyless.push(id);
        }
      }
      const healed = new Map<string, string>();
      if (keyless.length > 0) {
        const lastKey = areaGroup(data.projects, action.areaId).reduce<string | null>(
          (max, item) => (max === null || item.order > max ? item.order : max),
          null
        );
        keysBetween(lastKey, null, keyless.length).forEach((key, i) => {
          healed.set(keyless[i], key);
          keyed.set(keyless[i], key);
        });
      }
      const members = action.ids.flatMap(id =>
        keyed.has(id) ? [{ id, order: keyed.get(id)! }] : []
      );
      const changes = new Map(healed);
      for (const change of reorderKeys(members)) {
        changes.set(change.id, change.order);
      }
      if (changes.size === 0) {
        return data;
      }
      return {
        ...data,
        projects: data.projects.map(project =>
          changes.has(project.id)
            ? {
                ...project,
                areaOrder: { ...project.areaOrder, [action.areaId]: changes.get(project.id)! }
              }
            : project
        )
      };
    }

    case 'SET_TAG_NAME':
      return {
        ...data,
        tags: data.tags.map(tag => (tag.id === action.id ? { ...tag, name: action.name } : tag))
      };

    case 'DELETE_TAG':
      return {
        ...data,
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
      return updateProjectById(data, action.id, project =>
        withMissingAreaKeys(data, { ...project, ...action.patch })
      );

    case 'SET_PREFERENCES': {
      const settings = { ...data.settings };
      let changed = false;
      for (const key of USER_SETTINGS_FIELD_KEYS) {
        const value = action.patch[key];
        if (value !== undefined && value !== settings[key]) {
          (settings as Record<string, unknown>)[key] = value;
          changed = true;
        }
      }
      return changed ? { ...data, settings } : data;
    }

    case 'APPLY_REMOTE_UPSERT': {
      if (action.collection === 'user_settings') {
        const record = action.record;
        const same = USER_SETTINGS_FIELD_KEYS.every(key => record[key] === data.settings[key]);
        return same ? data : { ...data, settings: record };
      }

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
      if (action.collection === 'user_settings') {
        return data;
      }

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
        ...data,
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

      // AF7 (AREAS_AND_OKRS §3.6): a project's per-area key moves to the survivor, keeping the survivor's own
      // entry if it has one.
      const moveAreaKey = (areaOrder: Record<string, string>): Record<string, string> => {
        if (!(action.fromId in areaOrder)) {
          return areaOrder;
        }
        const { [action.fromId]: moved, ...rest } = areaOrder;
        return action.toId in rest ? rest : { ...rest, [action.toId]: moved };
      };

      const loser = data.tags.find(tag => tag.id === action.fromId);
      // The survivor is an area if either tag was; one that wasn't takes the loser's `areaOrder`. (The
      // survivor may not be in the store yet — its server record arrives later, over the pending update
      // `Outbox.rewriteTag` queues, so there is nothing to fold into here.)
      const mergeWinner = (tag: Tag): Tag =>
        tag.id === action.toId && loser?.isArea && !tag.isArea
          ? { ...tag, isArea: true, areaOrder: loser.areaOrder }
          : tag;

      return {
        ...data,
        tags: data.tags.filter(tag => tag.id !== action.fromId).map(mergeWinner),
        tasks: data.tasks.map(task => ({ ...task, tagIds: replace(task.tagIds) })),
        projects: data.projects.map(project => ({
          ...project,
          tagIds: replace(project.tagIds),
          areaOrder: moveAreaKey(project.areaOrder)
        }))
      };
    }

    default:
      return data;
  }
}
