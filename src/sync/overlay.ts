// The rebase overlay (SYNC_DESIGN.md §9): every server record, from realtime, resync or a batch
// response, passes through `applyServerRecord` before it can reach the store, so a pending local edit is
// never overwritten by a server copy that predates it. Pure: takes `MetaState` and a `PendingView` in,
// returns a new `MetaState` and the `RemoteAction` (if any) the caller should apply — never mutates its
// inputs, never touches storage or a real `ThingsSync`.

import { type ClientRecord, COLLECTIONS, isTombstone, toClientRecord } from './collections';
import { fromAreaOrderField, fromDayField, fromImportanceField, recordKey } from './mappers';
import type { PendingRecord, PendingView } from './outbox';
import type { Project, Tag, Task, ThingsData, UserSettings } from '../models/types';
import type { Collection, MetaState, ServerRecord } from './types';

export type RemoteUpsert =
  | { collection: 'tasks'; record: Task }
  | { collection: 'projects'; record: Project }
  | { collection: 'tags'; record: Tag }
  | { collection: 'user_settings'; record: UserSettings };

export type RemoteAction =
  { type: 'upsert'; upsert: RemoteUpsert } | { type: 'delete'; collection: Collection; id: string };

function mergePendingFields(
  collection: Collection,
  record: ServerRecord<Collection>,
  pending: PendingRecord | undefined
): ClientRecord<Collection> {
  if (!pending) {
    return toClientRecord(collection, record);
  }
  // Pending fields are record-shaped (post `toRecordFields`), so merge at the record level and convert
  // once — the spec's one refinement on top of the §9 pseudocode.
  const merged = { ...record, ...pending.fields } as ServerRecord<Collection>;
  return toClientRecord(collection, merged);
}

function upsertAction(collection: Collection, client: ClientRecord<Collection>): RemoteAction {
  return { type: 'upsert', upsert: { collection, record: client } as RemoteUpsert };
}

/**
 * §9's pseudocode, exactly, with the pending-fields refinement noted above. Returns a new `MetaState`
 * (the input is never mutated) and the action the caller should apply to the store, or `null` when
 * nothing should change (a stale event, or a tombstone hidden behind a pending create/update).
 */
export function applyServerRecord(
  meta: MetaState,
  outbox: PendingView,
  collection: Collection,
  record: ServerRecord<Collection>
): { meta: MetaState; action: RemoteAction | null } {
  const key = recordKey(collection, record.id);
  const existing = meta.records[key];

  if (existing && record.updated < existing.updated) {
    // Stale event — arrived after something newer already landed. No meta change either.
    return { meta, action: null };
  }

  const tombstone = isTombstone(collection, record);
  const nextRecords = { ...meta.records, [key]: { updated: record.updated, tombstone } };
  const nextCursor = { ...meta.cursor };
  if (!nextCursor[collection] || record.updated > nextCursor[collection]!) {
    nextCursor[collection] = record.updated;
  }
  const nextMeta: MetaState = { ...meta, records: nextRecords, cursor: nextCursor };

  const pending = outbox.pending(collection, record.id);

  if (tombstone) {
    if (pending && (pending.create || !pending.tombstone)) {
      // A pending create/update for this record hasn't resolved yet — keep the local copy until it does.
      return { meta: nextMeta, action: null };
    }
    return { meta: nextMeta, action: { type: 'delete', collection, id: record.id } };
  }

  if (pending?.tombstone) {
    // A pending tombstone hides a server record that's still live from its point of view.
    return { meta: nextMeta, action: { type: 'delete', collection, id: record.id } };
  }

  const client = mergePendingFields(collection, record, pending);
  return { meta: nextMeta, action: upsertAction(collection, client) };
}

/** What a full fetch returned, per collection. A collection that is absent returned nothing. */
export type ServerRecords = { [C in Collection]?: ServerRecord<C>[] };

/**
 * §10.2's Full resync: live server records overlaid with pending fields; tombstones excluded from the
 * result but still recorded in `meta`; a record with a pending tombstone is excluded even if the server
 * still has it live; a pending create the server doesn't have yet is taken from `local` (which has
 * `createdAt`, the one field a from-scratch client record can't have) with pending fields applied on top.
 * Meta and cursors are rebuilt entirely from the response.
 *
 * The `user_settings` singleton (PREFERENCES.md §5.3): the server's record with pending fields layered on
 * top, so a queued preference change survives a resync; if the server returned none, `local.settings` stays
 * as it is (it already holds any local change). Reconstruction of pending creates below is records-only: a
 * client never creates a singleton.
 */
export function buildReplaceAll(
  server: ServerRecords,
  outbox: PendingView,
  local: ThingsData
): { data: ThingsData; meta: MetaState } {
  const records: MetaState['records'] = {};
  const cursor: MetaState['cursor'] = {};

  function bumpCursor(collection: Collection, updated: string) {
    if (!cursor[collection] || updated > cursor[collection]!) {
      cursor[collection] = updated;
    }
  }

  const tasks: Task[] = [];
  const projects: Project[] = [];
  const tags: Tag[] = [];
  const settings: UserSettings[] = [];
  const seenKeys = new Set<string>();

  function processCollection<C extends Collection>(
    collection: C,
    serverRecords: ServerRecord<C>[] | undefined,
    out: Array<ClientRecord<Collection>>
  ) {
    for (const record of serverRecords ?? []) {
      const key = recordKey(collection, record.id);
      seenKeys.add(key);
      const tombstone = isTombstone(collection, record as ServerRecord<Collection>);
      records[key] = { updated: record.updated, tombstone };
      bumpCursor(collection, record.updated);

      const pending = outbox.pending(collection, record.id);
      if (tombstone) {
        continue; // never enters ThingsData
      }
      if (pending?.tombstone) {
        continue; // pending tombstone hides a live server record
      }
      out.push(mergePendingFields(collection, record as ServerRecord<Collection>, pending));
    }
  }

  processCollection('tasks', server.tasks, tasks);
  processCollection('projects', server.projects, projects);
  processCollection('tags', server.tags, tags);
  processCollection('user_settings', server.user_settings, settings);

  // Pending creates the server doesn't have yet: reconstruct from the local copy (has createdAt), with
  // pending fields layered on top so the reconstruction reflects the latest queued edit.
  for (const key of outbox.pendingKeys()) {
    if (seenKeys.has(key)) continue;
    const [collection, id] = key.split('/') as [Collection, string];
    if (COLLECTIONS[collection].shape !== 'records') continue;
    const pending = outbox.pending(collection, id);
    if (!pending?.create || pending.tombstone) continue;

    if (collection === 'tasks') {
      const base = local.tasks.find(t => t.id === id);
      if (base) tasks.push(applyPendingToLocal(base, pending) as Task);
    } else if (collection === 'projects') {
      const base = local.projects.find(p => p.id === id);
      if (base) projects.push(applyPendingToLocal(base, pending) as Project);
    } else {
      const base = local.tags.find(t => t.id === id);
      if (base) tags.push({ ...base, ...pendingTagFields(pending) });
    }
  }

  return {
    data: { tasks, projects, tags, settings: settings[0] ?? local.settings },
    meta: { records, cursor, lastFullSyncAt: new Date().toISOString() }
  };
}

/** Applies a pending record's fields (record-shaped: `project`/`tags`/day-strings/instant-strings) onto a
 * local `Task`/`Project`, by round-tripping through the same field names `toRecordFields` produces —
 * simplest expressed as "reuse the item, overwrite what the pending record-shaped fields name". Since the
 * pending fields use record field names (`project`, `tags`) rather than client names (`projectId`,
 * `tagIds`), a small local translation covers just the renames; everything else matches 1:1. */
function applyPendingToLocal(base: Task, pending: PendingRecord): Task;
function applyPendingToLocal(base: Project, pending: PendingRecord): Project;
function applyPendingToLocal(base: Task | Project, pending: PendingRecord): Task | Project {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(pending.fields)) {
    if (key === 'project') {
      out.projectId = value === '' ? null : value;
    } else if (key === 'tags') {
      out.tagIds = value;
    } else if (key === 'deadline' || key === 'upcomingAt') {
      // Day-only fields are stored at UTC noon (DATA_MODEL §5.4) — reading them back with plain
      // `new Date(value)` gives that UTC instant, not the local-midnight calendar day the mapper
      // reconstructs, which is wrong away from UTC (e.g. Pacific/Kiritimati, UTC+14: UTC noon is already
      // the *next* local day). Reuse the mapper's own day-field reader instead of duplicating the rule.
      out[key] = fromDayField(value as string);
    } else if (key === 'importance') {
      // `""` on the wire is `null` (undecided, on purpose: EM3), never a default.
      out[key] = fromImportanceField(value as string);
    } else if (key === 'processedAt' || key === 'deletedAt') {
      out[key] = value ? new Date(value as string) : null;
    } else {
      out[key] = value;
    }
  }
  return out as unknown as Task | Project;
}

function pendingTagFields(pending: PendingRecord): Partial<Tag> {
  const out: Partial<Tag> = {};
  if (typeof pending.fields.name === 'string') out.name = pending.fields.name;
  if (typeof pending.fields.isArea === 'boolean') out.isArea = pending.fields.isArea;
  // `""` on the wire is `null` (not an area, AF1).
  if (typeof pending.fields.areaOrder === 'string') {
    out.areaOrder = fromAreaOrderField(pending.fields.areaOrder);
  }
  return out;
}

/** Minimal shape of the store's sync handle this needs — matches `ThingsProvider`'s `sync` (B5b wires the
 * real one in). Kept narrow so tests can hand a spy object instead of a real provider. */
export interface RemoteSyncTarget {
  applyRemoteUpsert(upsert: RemoteUpsert): void;
  applyRemoteDelete(collection: Collection, id: string): void;
}

/** Applies a list of `RemoteAction`s (as produced by `applyServerRecord`, in order) to a `sync` handle. */
export function toSyncCalls(actions: Array<RemoteAction | null>, sync: RemoteSyncTarget): void {
  for (const action of actions) {
    if (!action) continue;
    if (action.type === 'upsert') {
      sync.applyRemoteUpsert(action.upsert);
    } else {
      sync.applyRemoteDelete(action.collection, action.id);
    }
  }
}
