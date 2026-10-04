// Shared types for the sync layer (SYNC_DESIGN.md §7, §11, §15). Pure data shapes only — no I/O, no
// PocketBase SDK imports here (that's `batch.ts`'s job). See `src/sync/README.md` for how these fit
// together and `CLAUDE.md` for the rules that keep this layer honest (never hand-edit `pb-types.ts`,
// never generate/rewrite `order`, every delete is a tombstone).

import type { Collection } from '../state/diff';
import type {
  ProjectsResponse,
  TagsResponse,
  TasksResponse,
  UserSettingsResponse
} from './pb-types';

export type { Collection };

/** The server's shape for a record of `C`, as returned by the PocketBase SDK (system fields included). */
export type ServerRecord<C extends Collection> = C extends 'tasks'
  ? TasksResponse
  : C extends 'projects'
    ? ProjectsResponse
    : C extends 'tags'
      ? TagsResponse
      : UserSettingsResponse;

/**
 * A `Change` (src/state/diff.ts) translated to PocketBase record fields (DATA_MODEL §5.3–5.4) and with
 * every delete rewritten to a tombstone update (SYNC_DESIGN §6) — there is no `'delete'` op here, only
 * `'create'` and `'update'`.
 */
export type WireChange =
  | { collection: Collection; op: 'create'; id: string; fields: Record<string, unknown> }
  | { collection: Collection; op: 'update'; id: string; fields: Record<string, unknown> };

/** One durable, atomic unit of local work: everything `diffThingsData` produced for a single reducer
 * action, already mapped to wire form. The outbox persists an ordered list of these (SYNC_DESIGN §7). */
export interface OutboxUnit {
  /** Monotonic per user; the order units are sent in. */
  seq: number;
  /** Device clock, for display only — never used to order or compare. */
  createdAt: string;
  /** The reducer action type this unit came from, for the sync panel and logs. */
  actionType: string;
  changes: WireChange[];
  attempts: number;
  lastError?: SyncError;
}

export interface QuarantineEntry {
  unit: OutboxUnit;
  error: SyncError;
  quarantinedAt: string;
}

export interface RecoverySlot {
  id: string;
  createdAt: string;
  reason: 'count-regressed' | 'cursor-regressed' | 'manual';
  data: import('../models/types').ThingsData;
  outbox: OutboxUnit[];
  /** Partial: a slot saved before `user_settings` joined the registry (P3) has no count for it. Readers
   * treat a missing count as 0. */
  serverCounts: Partial<Record<Collection, number>>;
  knownCounts: Partial<Record<Collection, number>>;
  /** B7.2: whether the one-time "server went back in time" banner (SYNC_DESIGN §10.3 step 4) for this
   * slot has been dismissed. Undefined/absent means "not yet" — every slot saved before B7.2 reads as not
   * dismissed, which is the safe default (an old slot's banner just gets dismissed once on next load). */
  bannerDismissed?: boolean;
}

/** One record found in a recovery slot's saved data (SYNC_DESIGN.md §10.3's "the panel lists the records
 * that exist in the slot but not on the server, or differ from it") that the panel's Recovery section
 * shows: either missing from the current data entirely, or present but differing in some fields. */
export interface RecoveryDiffEntry {
  collection: Collection;
  id: string;
  /** The record's name in the slot (what it was called before the rollback), falling back to the id. */
  name: string;
  status: 'missing' | 'differs';
  /** Set when `status` is `'differs'`: the client field names that differ between the slot and the
   * current data. */
  differingFields?: string[];
}

/** One tombstoned record from the last 24 h (SYNC_DESIGN.md §6.1/D14), fetched live from the server —
 * these never enter `ThingsData` (§6), so there is nothing to read locally. */
export interface RecentlyDeletedEntry {
  collection: Collection;
  id: string;
  name: string;
  /** `purgedAt` (tasks/projects) or `deletedAt` (tags), ISO. */
  when: string;
  /** Set for a task: its project id at the time it was purged, so the panel can note "purged with its
   * project" (§6.1's "same purgedAt, project = it"). `null`/absent for a project or a tag, or a task with
   * no project. */
  projectId?: string | null;
}

/**
 * Per-record bookkeeping the overlay needs (SYNC_DESIGN §7, §9): the last server `updated` seen for a
 * record (for the stale guard) and whether that copy is a tombstone. `cursor` is the max `updated` seen
 * per collection so far, used to bound a delta resync (B5b). Keyed by `"<collection>/<id>"` (`recordKey`
 * in `mappers.ts`).
 */
export interface MetaState {
  records: Record<string, { updated: string; tombstone: boolean }>;
  cursor: Partial<Record<Collection, string>>;
  lastFullSyncAt: string | null;
}

/**
 * One row per §11 of SYNC_DESIGN.md. `network` and `server` are both transient (retry with backoff);
 * the rest need a specific reaction (auth refresh, tag merge, quarantine, pause).
 */
export type SyncErrorKind =
  | 'network'
  | 'server'
  | 'rateLimited'
  | 'auth'
  | 'tagConflict'
  | 'alreadyExists'
  | 'permanent'
  | 'config'
  | 'forbidden';

export interface SyncError {
  kind: SyncErrorKind;
  /** The HTTP status this was classified from — the real (possibly nested) status, not necessarily the
   * outer `/api/batch` status (which is always 400 on any failure — see `backend/CLAUDE.md`). */
  status: number;
  code?: string;
  message: string;
  /** Set when classified from a batch response: which sub-request failed. */
  subRequestIndex?: number;
  /** Set for a field validation error (e.g. `validation_not_unique`). */
  field?: string;
}
