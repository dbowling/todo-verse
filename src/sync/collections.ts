// The collection registry (PREFERENCES.md PE9, §5.4, §6): the single list of collections the sync engine
// carries. Every module that used to hard-code `['tasks', 'projects', 'tags']` or branch per collection
// (resync, realtime, rate budget, batch ordering, outbox tombstone detection, the overlay) iterates or asks
// this registry instead, so a new collection is one entry here and nothing else in the engine changes.
//
// Adding a collection = the checklist in PREFERENCES.md §6 (schema, client model, field keys and diff,
// reducer, mappers, then an entry below, integration test, docs).
//
// What stays outside the registry because it is collection-specific by nature: `recentlyDeleted.ts` (the
// Undo list) and `tagMerge.ts` (the tags-only duplicate-name rule). Everything in this file is pure.

import type { Project, Tag, Task, UserSettings } from '../models/types';
import type { Collection } from '../state/diff';
import { toProject, toTag, toTask, toUserSettings } from './mappers';
import type { ServerRecord } from './types';

/** The client-side shape a collection's server record converts to. */
export type ClientRecord<C extends Collection> = C extends 'tasks'
  ? Task
  : C extends 'projects'
    ? Project
    : C extends 'tags'
      ? Tag
      : UserSettings;

export interface CollectionEntry<C extends Collection = Collection> {
  readonly name: C;
  /** `'records'`: an array of records by id on `ThingsData`. `'singleton'`: one value on `ThingsData`
   * (`user_settings` → `settings`), addressed by the signed-in user's id on the wire (PE4). */
  readonly shape: 'records' | 'singleton';
  /** Server record → client value. Never carries the tombstone field (SYNC_DESIGN §6). */
  toClient(record: ServerRecord<C>): ClientRecord<C>;
  /** The server-only field whose non-empty value marks a deleted record (§6), or `null` when records of
   * this collection are never deleted. */
  readonly tombstoneField: 'purgedAt' | 'deletedAt' | null;
  /** Where this collection's creates sort within a batch: referenced collections first (tags < projects <
   * tasks). `null`: a client never creates one (the server does, PE1). */
  readonly createRank: number | null;
}

export const COLLECTIONS: { readonly [C in Collection]: CollectionEntry<C> } = {
  tasks: {
    name: 'tasks',
    shape: 'records',
    toClient: toTask,
    tombstoneField: 'purgedAt',
    createRank: 2
  },
  projects: {
    name: 'projects',
    shape: 'records',
    toClient: toProject,
    tombstoneField: 'purgedAt',
    createRank: 1
  },
  tags: {
    name: 'tags',
    shape: 'records',
    toClient: toTag,
    tombstoneField: 'deletedAt',
    createRank: 0
  },
  user_settings: {
    name: 'user_settings',
    shape: 'singleton',
    toClient: toUserSettings,
    tombstoneField: null,
    createRank: null
  }
};

/** Every synced collection, in the order resync probes and fetches them. */
export const SYNCED_COLLECTIONS: readonly Collection[] = [
  'tasks',
  'projects',
  'tags',
  'user_settings'
];

/** Client-creatable collections in the order their creates go out in a batch (SYNC_DESIGN §8.2 step 2):
 * a record is created after every collection it references. */
export const CREATE_ORDER: readonly Collection[] = SYNCED_COLLECTIONS.filter(
  c => COLLECTIONS[c].createRank !== null
).sort((a, b) => COLLECTIONS[a].createRank! - COLLECTIONS[b].createRank!);

/** Deletable collections in the order their tombstones go out: the reverse of `CREATE_ORDER`, so a record
 * is tombstoned before anything it references. */
export const TOMBSTONE_ORDER: readonly Collection[] = [...CREATE_ORDER]
  .reverse()
  .filter(c => COLLECTIONS[c].tombstoneField !== null);

export function tombstoneFieldOf(collection: Collection): 'purgedAt' | 'deletedAt' | null {
  return COLLECTIONS[collection].tombstoneField;
}

/** A record with its tombstone field set is server-only state, never a client record (SYNC_DESIGN §6).
 * A collection with no tombstone field never has one. */
export function isTombstone(collection: Collection, record: ServerRecord<Collection>): boolean {
  const field = tombstoneFieldOf(collection);
  if (field === null) return false;
  return (record as unknown as Record<string, unknown>)[field] !== '';
}

/** Whether a record-shaped field bag (a wire update) sets the collection's tombstone field. */
export function isTombstoneFields(
  collection: Collection,
  fields: Record<string, unknown>
): boolean {
  const field = tombstoneFieldOf(collection);
  return field !== null && typeof fields[field] === 'string' && fields[field] !== '';
}

export function toClientRecord<C extends Collection>(
  collection: C,
  record: ServerRecord<C>
): ClientRecord<C> {
  return COLLECTIONS[collection].toClient(record);
}

/** `{ tasks: init, projects: init, … }` over every registered collection. */
export function perCollection<T>(init: (collection: Collection) => T): Record<Collection, T> {
  return Object.fromEntries(SYNCED_COLLECTIONS.map(c => [c, init(c)])) as Record<Collection, T>;
}

export function emptyCounts(): Record<Collection, number> {
  return perCollection(() => 0);
}
