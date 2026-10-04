// `diffThingsData(prev, next)` — the transport-agnostic half of "persist each mutation" (DATA_MODEL.md
// §6.2): given the store's data before and after a reducer action, returns the minimal set of
// create/update/delete operations a backend adapter needs to apply. `ThingsProvider`'s `onLocalChange`
// calls this once per local action so an adapter can send the result as one atomic batch.

import type { Project, Tag, Task, ThingsData } from '../models/types';
import {
  diffChangedFields,
  PROJECT_FIELD_KEYS,
  pickFields,
  TAG_FIELD_KEYS,
  TASK_FIELD_KEYS,
  USER_SETTINGS_FIELD_KEYS
} from './fieldDiff';

/** The synced collections. `src/sync/collections.ts` is the registry that carries what each one needs. */
export type Collection = 'tasks' | 'projects' | 'tags' | 'user_settings';

/** The client-side placeholder id of the `user_settings` singleton (PREFERENCES.md §5.1, PE4): settings
 * have no id on the client, so a `Change` for them carries this one. The wire layer rewrites it to the
 * signed-in user's id, which is the record's real id (PE1). */
export const SETTINGS_ID = 'self';
export type ChangeOp = 'create' | 'update' | 'delete';

export interface Change {
  collection: Collection;
  op: ChangeOp;
  id: string;
  /** All fields for a `create`; only the changed fields for an `update`; omitted for a `delete`. */
  fields?: Record<string, unknown>;
}

function byId<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map(item => [item.id, item]));
}

/**
 * Output ordering is safe to apply in sequence against a relational backend: tag creates (tasks/projects
 * reference tags), then project creates (tasks reference projects), then task creates; then every
 * update (the settings singleton's last); then task deletes, project deletes, tag deletes (the reverse dependency order, and cascade
 * deletes on the backend — e.g. deleting a project's tasks — should already have happened, so these are
 * safe even if some rows are already gone).
 */
export function diffThingsData(prev: ThingsData, next: ThingsData): Change[] {
  const prevTags = byId(prev.tags);
  const nextTags = byId(next.tags);
  const prevProjects = byId(prev.projects);
  const nextProjects = byId(next.projects);
  const prevTasks = byId(prev.tasks);
  const nextTasks = byId(next.tasks);

  const changes: Change[] = [];

  for (const [id, tag] of nextTags) {
    if (!prevTags.has(id)) {
      changes.push({
        collection: 'tags',
        op: 'create',
        id,
        fields: pickFields(tag, TAG_FIELD_KEYS)
      });
    }
  }
  for (const [id, project] of nextProjects) {
    if (!prevProjects.has(id)) {
      changes.push({
        collection: 'projects',
        op: 'create',
        id,
        fields: pickFields(project, PROJECT_FIELD_KEYS)
      });
    }
  }
  for (const [id, task] of nextTasks) {
    if (!prevTasks.has(id)) {
      changes.push({
        collection: 'tasks',
        op: 'create',
        id,
        fields: pickFields(task, TASK_FIELD_KEYS)
      });
    }
  }

  pushUpdates(changes, prevTags, nextTags, 'tags', TAG_FIELD_KEYS);
  pushUpdates(changes, prevProjects, nextProjects, 'projects', PROJECT_FIELD_KEYS);
  pushUpdates(changes, prevTasks, nextTasks, 'tasks', TASK_FIELD_KEYS);

  // The singleton: one update carrying only the changed preferences. Never a create or a delete — the
  // server creates the record (PE1) and nothing deletes it (PE6).
  const settingsFields = diffChangedFields(prev.settings, next.settings, USER_SETTINGS_FIELD_KEYS);
  if (Object.keys(settingsFields).length > 0) {
    changes.push({
      collection: 'user_settings',
      op: 'update',
      id: SETTINGS_ID,
      fields: settingsFields as Record<string, unknown>
    });
  }

  for (const id of prevTasks.keys()) {
    if (!nextTasks.has(id)) {
      changes.push({ collection: 'tasks', op: 'delete', id });
    }
  }
  for (const id of prevProjects.keys()) {
    if (!nextProjects.has(id)) {
      changes.push({ collection: 'projects', op: 'delete', id });
    }
  }
  for (const id of prevTags.keys()) {
    if (!nextTags.has(id)) {
      changes.push({ collection: 'tags', op: 'delete', id });
    }
  }

  return changes;
}

function pushUpdates<T extends Task | Project | Tag>(
  changes: Change[],
  prevById: Map<string, T>,
  nextById: Map<string, T>,
  collection: Collection,
  keys: readonly (keyof T)[]
): void {
  for (const [id, after] of nextById) {
    const before = prevById.get(id);
    if (!before) {
      continue;
    }
    const fields = diffChangedFields(before, after, keys);
    if (Object.keys(fields).length > 0) {
      changes.push({ collection, op: 'update', id, fields: fields as Record<string, unknown> });
    }
  }
}
