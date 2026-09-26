// B7.3 (SYNC_DESIGN.md §6.1, D14): the sync panel's "Recently deleted" section lists tombstones from the
// last 24 h, fetched live from the server since tombstones never enter `ThingsData` (§6) — there is nothing
// to read locally. Undo is an ordinary local write through the outbox that clears the tombstone field
// (`buildUndoChanges` builds the `WireChange`s; `engine.ts`'s `undoDelete` enqueues them); the restored
// record then arrives live through the normal inbound path, same as any other upsert. No engine state
// lives here — these are plain functions the engine wraps, injected with `pb` so they're unit-testable with
// the same fake PocketBase `engine.test.ts` already uses.

import type PocketBase from 'pocketbase';
import type { Collection, RecentlyDeletedEntry, ServerRecord, WireChange } from './types';

const RECENTLY_DELETED_WINDOW_MS = 24 * 60 * 60 * 1000;

/** PocketBase's own filter-literal timestamp format (a space, not `T` — matches `resync.ts`'s
 * `toFilterTimestamp`, kept as its own copy since the two modules don't otherwise share helpers). */
function toFilterTimestamp(d: Date): string {
  return d.toISOString().replace('T', ' ');
}

function displayName(name: string | undefined, id: string): string {
  return name?.trim() ? name : id;
}

/** Every tombstoned task, project and tag from the last 24 h (`purgedAt`/`deletedAt` >= `now - 24h`),
 * newest first. */
export async function listRecentlyDeleted(
  pb: PocketBase,
  now: Date
): Promise<RecentlyDeletedEntry[]> {
  const since = toFilterTimestamp(new Date(now.getTime() - RECENTLY_DELETED_WINDOW_MS));

  const [tasks, projects, tags] = await Promise.all([
    pb.collection('tasks').getFullList<ServerRecord<'tasks'>>({
      filter: pb.filter('purgedAt != "" && purgedAt >= {:since}', { since }),
      sort: '-purgedAt'
    }),
    pb.collection('projects').getFullList<ServerRecord<'projects'>>({
      filter: pb.filter('purgedAt != "" && purgedAt >= {:since}', { since }),
      sort: '-purgedAt'
    }),
    pb.collection('tags').getFullList<ServerRecord<'tags'>>({
      filter: pb.filter('deletedAt != "" && deletedAt >= {:since}', { since }),
      sort: '-deletedAt'
    })
  ]);

  const entries: RecentlyDeletedEntry[] = [
    ...tasks.map(t => ({
      collection: 'tasks' as const,
      id: t.id,
      name: displayName(t.name, t.id),
      when: t.purgedAt,
      projectId: t.project || null
    })),
    ...projects.map(p => ({
      collection: 'projects' as const,
      id: p.id,
      name: displayName(p.name, p.id),
      when: p.purgedAt
    })),
    ...tags.map(t => ({
      collection: 'tags' as const,
      id: t.id,
      name: displayName(t.name, t.id),
      when: t.deletedAt
    }))
  ];

  return entries.sort((a, b) => (a.when < b.when ? 1 : a.when > b.when ? -1 : 0));
}

/**
 * The `WireChange`s to undo one recently-deleted record (§6.1):
 * - a tag: just clears `deletedAt`. If its name was reused meanwhile, the update fails server-side
 *   (`validation_not_unique`) and the caller's normal error handling (quarantine) surfaces it — nothing
 *   here needs to anticipate that.
 * - a task: clears its own `purgedAt`; if its project is *still* purged, also clears the project's
 *   `purgedAt` so the restored task isn't left under a deleted project.
 * - a project: clears its own `purgedAt`, and clears `purgedAt` on every task purged in the same unit
 *   (same `purgedAt` value, `project` = this project) — Empty Trash stamps one `purgedAt` across a project
 *   and the tasks purged with it (`wire.ts`'s "one timestamp per unit"), so an exact match identifies them.
 */
export async function buildUndoChanges(
  pb: PocketBase,
  collection: Collection,
  id: string
): Promise<WireChange[]> {
  if (collection === 'tags') {
    return [{ collection: 'tags', op: 'update', id, fields: { deletedAt: '' } }];
  }

  if (collection === 'tasks') {
    const changes: WireChange[] = [
      { collection: 'tasks', op: 'update', id, fields: { purgedAt: '' } }
    ];
    const task = await pb
      .collection('tasks')
      .getOne<ServerRecord<'tasks'>>(id)
      .catch(() => null);
    if (task?.project) {
      const project = await pb
        .collection('projects')
        .getOne<ServerRecord<'projects'>>(task.project)
        .catch(() => null);
      if (project?.purgedAt) {
        changes.push({
          collection: 'projects',
          op: 'update',
          id: project.id,
          fields: { purgedAt: '' }
        });
      }
    }
    return changes;
  }

  // collection === 'projects'
  const changes: WireChange[] = [
    { collection: 'projects', op: 'update', id, fields: { purgedAt: '' } }
  ];
  const project = await pb
    .collection('projects')
    .getOne<ServerRecord<'projects'>>(id)
    .catch(() => null);
  if (project?.purgedAt) {
    const siblingTasks = await pb.collection('tasks').getFullList<ServerRecord<'tasks'>>({
      filter: pb.filter('project = {:pid} && purgedAt = {:pat}', {
        pid: id,
        pat: project.purgedAt
      })
    });
    for (const task of siblingTasks) {
      changes.push({ collection: 'tasks', op: 'update', id: task.id, fields: { purgedAt: '' } });
    }
  }
  return changes;
}
