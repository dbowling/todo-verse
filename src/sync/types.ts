// Shared types for the sync layer (SYNC_DESIGN.md §7, §11, §15). Pure data shapes only — no I/O, no
// PocketBase SDK imports here (that's `batch.ts`'s job). See `src/sync/README.md` for how these fit
// together and `CLAUDE.md` for the rules that keep this layer honest (never hand-edit `pb-types.ts`,
// never generate/rewrite `order`, every delete is a tombstone).

import type { Collection } from '../state/diff';
import type { ProjectsResponse, TagsResponse, TasksResponse } from './pb-types';

export type { Collection };

/** The server's shape for a record of `C`, as returned by the PocketBase SDK (system fields included). */
export type ServerRecord<C extends Collection> = C extends 'tasks'
  ? TasksResponse
  : C extends 'projects'
    ? ProjectsResponse
    : TagsResponse;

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
  serverCounts: Record<Collection, number>;
  knownCounts: Record<Collection, number>;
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
