// Turns a run of outbox units into one `/api/batch` request (SYNC_DESIGN.md §8.2), sends it through the
// PocketBase SDK, and classifies whatever comes back (§11). This is the one module in `src/sync` that
// talks to the SDK, and it does as little as possible: `sendBatch` is a thin adapter, nothing here
// retries or waits — that's the engine's job (B5b).

import type PocketBase from 'pocketbase';
import type { Collection, OutboxUnit, ServerRecord, SyncError } from './types';

export interface SubRequest {
  collection: Collection;
  op: 'create' | 'update';
  id: string;
  fields: Record<string, unknown>;
}

/** Which outbox units (or parts of a split unit) a batch's requests came from, so `Outbox.confirm` knows
 * what to drop once the batch succeeds. */
export interface BatchCover {
  seq: number;
  /** Record keys (`"<collection>/<id>"`) covered, when only part of the unit made it into this batch.
   * Omitted means the whole unit is covered. */
  ids?: string[];
}

export interface BatchPlan {
  requests: SubRequest[];
  covers: BatchCover[];
}

export interface BatchLimits {
  maxRequests: number;
  createsRemaining: Record<Collection, number>;
}

const CREATE_ORDER: Collection[] = ['tags', 'projects', 'tasks'];
const TOMBSTONE_ORDER: Collection[] = ['tasks', 'projects', 'tags'];

function recordKeyOf(collection: Collection, id: string): string {
  return `${collection}/${id}`;
}

function tombstoneField(collection: Collection): 'purgedAt' | 'deletedAt' {
  return collection === 'tags' ? 'deletedAt' : 'purgedAt';
}

function isTombstoneUpdate(collection: Collection, fields: Record<string, unknown>): boolean {
  const key = tombstoneField(collection);
  return typeof fields[key] === 'string' && fields[key] !== '';
}

interface MergedRecord {
  collection: Collection;
  id: string;
  op: 'create' | 'update';
  fields: Record<string, unknown>;
  /** Seq of every unit that contributed a change to this record, in the order they were merged — used to
   * build `BatchCover`s once we know which merged records made it into the plan. */
  seqs: number[];
  dropped: boolean;
}

/**
 * Per-record coalescing (SYNC_DESIGN §8.2 step 1), across all of `units` in unit order:
 * - `create` (+ later updates) → one `create`, fields merged, later wins.
 * - `update`s only → one `update`, fields merged, later wins.
 * - a `create` followed by a tombstone update *within this same input* → both dropped (the server never
 *   saw the record, so there's nothing to tell it).
 *
 * Returns the merged records in the fixed send order (§8.2 step 2): creates (tags, projects, tasks),
 * then non-tombstone updates, then tombstone updates (tasks, projects, tags). A record whose merged
 * fields both edit something and set a tombstone is placed with the tombstones.
 */
export function coalesce(units: OutboxUnit[]): SubRequest[] {
  return coalesceWithSeqs(units).map(({ collection, id, op, fields }) => ({
    collection,
    id,
    op,
    fields
  }));
}

/** Orders merged records the one fixed way §8.2 step 2 specifies: creates (tags, then projects, then
 * tasks — so relations resolve), then non-tombstone updates, then tombstone updates (tasks, then
 * projects, then tags). Used both for the final request order (`buildPlanFromMerged`) and for deciding
 * which prefix of an oversized unit to take when splitting (`planBatch`) — the two must agree, or a split
 * chunk could put a task create ahead of the project/tag create it references. */
function orderMerged(merged: MergedRecord[]): MergedRecord[] {
  const creates = CREATE_ORDER.flatMap(collection =>
    merged.filter(r => r.op === 'create' && r.collection === collection)
  );
  const nonTombstoneUpdates = merged.filter(
    r => r.op === 'update' && !isTombstoneUpdate(r.collection, r.fields)
  );
  const tombstoneUpdates = TOMBSTONE_ORDER.flatMap(collection =>
    merged.filter(
      r =>
        r.op === 'update' && r.collection === collection && isTombstoneUpdate(collection, r.fields)
    )
  );
  return [...creates, ...nonTombstoneUpdates, ...tombstoneUpdates];
}

function coalesceWithSeqs(units: OutboxUnit[]): MergedRecord[] {
  const byKey = new Map<string, MergedRecord>();
  const order: string[] = [];

  for (const unit of units) {
    for (const change of unit.changes) {
      const key = recordKeyOf(change.collection, change.id);
      const existing = byKey.get(key);

      if (!existing) {
        byKey.set(key, {
          collection: change.collection,
          id: change.id,
          op: change.op,
          fields: { ...change.fields },
          seqs: [unit.seq],
          dropped: false
        });
        order.push(key);
        continue;
      }

      existing.fields = { ...existing.fields, ...change.fields };
      existing.seqs.push(unit.seq);

      if (
        existing.op === 'create' &&
        change.op === 'update' &&
        isTombstoneUpdate(change.collection, change.fields)
      ) {
        // create + tombstone, same input: the server never saw it — drop entirely.
        existing.dropped = true;
      }
    }
  }

  const merged = order.map(key => byKey.get(key)!).filter(r => !r.dropped);
  return orderMerged(merged);
}

/**
 * Builds a batch from the head of the outbox, in seq order, while it fits `limits` (§8.2 step 3). Takes
 * whole units while they fit; if the head unit alone doesn't fit (an oversized Empty Trash, tag delete, or
 * a large batch of task creates under a shared new project), splits it into the longest whole-record
 * prefix, in the same fixed order requests are sent in (creates: tags, projects, tasks; then
 * non-tombstone updates; then tombstones: tasks, projects, tags — see `orderMerged`), that fits. Returns
 * `null` when nothing fits at all (e.g. the create budget is 0 and the head starts with a create).
 */
export function planBatch(units: OutboxUnit[], limits: BatchLimits): BatchPlan | null {
  if (units.length === 0) return null;

  const createBudget = { ...limits.createsRemaining };

  function fits(merged: MergedRecord[]): boolean {
    if (merged.length > limits.maxRequests) return false;
    const perCollectionCreates: Record<string, number> = {};
    for (const r of merged) {
      if (r.op === 'create') {
        perCollectionCreates[r.collection] = (perCollectionCreates[r.collection] ?? 0) + 1;
      }
    }
    for (const [collection, count] of Object.entries(perCollectionCreates)) {
      if (count > (createBudget[collection as Collection] ?? 0)) return false;
    }
    return true;
  }

  // Try taking whole units from the head, growing until it no longer fits.
  let takenWhole: OutboxUnit[] = [];
  for (let i = 0; i < units.length; i++) {
    const candidate = [...takenWhole, units[i]];
    if (fits(coalesceWithSeqs(candidate))) {
      takenWhole = candidate;
    } else {
      break;
    }
  }

  if (takenWhole.length > 0) {
    const merged = coalesceWithSeqs(takenWhole);
    return buildPlanFromMerged(
      merged,
      takenWhole.map(u => u.seq)
    );
  }

  // The head unit alone doesn't fit: split it into a whole-record chunk that does.
  const head = units[0];
  const mergedHead = coalesceWithSeqs([head]);
  if (mergedHead.length === 0) {
    // Everything in the head was dropped (create+tombstone cancel out) — the unit is fully "sent" with
    // zero requests; cover it whole so the caller can drop it from the outbox.
    return { requests: [], covers: [{ seq: head.seq }] };
  }

  // Take the longest *prefix* of the head's records in the same fixed order `buildPlanFromMerged` sends
  // them in (creates: tags, projects, tasks; then non-tombstone updates; then tombstones: tasks,
  // projects, tags — §8.2 step 2). This is not the same as "tasks before projects before tags": that
  // split order only applies within the tombstone group. A create can reference another record created
  // earlier in the *same* batch (a task's `project`, an item's `tags`), so a chunk must never contain a
  // create that comes after — in the fixed send order — a create it depends on but that didn't make the
  // cut; stopping at the first record that doesn't fit (rather than skipping ahead to one that does)
  // guarantees that, since every create a later create could reference sorts earlier in this order.
  const ordered = orderMerged(mergedHead);
  const chosen: MergedRecord[] = [];
  for (const r of ordered) {
    const attempt = [...chosen, r];
    if (fits(attempt)) {
      chosen.push(r);
    } else {
      break;
    }
  }

  if (chosen.length === 0) {
    // Not even the first record fits (e.g. the create budget is 0 and the head starts with a create).
    return null;
  }

  return buildPlanFromMerged(chosen);
}

/** @param wholeSeqs When set (the "take whole units from the head" path), every one of these seqs is
 * covered whole regardless of how many records it ended up contributing to `merged` — including a unit
 * whose changes fully canceled out (create+tombstone), which contributes none. When omitted (the "split
 * one oversized unit" path), covers are built per-record from `merged` instead, since only part of the
 * unit may have been taken. */
function buildPlanFromMerged(merged: MergedRecord[], wholeSeqs?: number[]): BatchPlan {
  const ordered = orderMerged(merged);

  const requests: SubRequest[] = ordered.map(({ collection, id, op, fields }) => ({
    collection,
    id,
    op,
    fields
  }));

  if (wholeSeqs) {
    return { requests, covers: wholeSeqs.map(seq => ({ seq })) };
  }

  // Split path: group by seq, covering only the record ids that made it into this chunk.
  const coveredKeysBySeq = new Map<number, Set<string>>();
  for (const r of merged) {
    for (const seq of r.seqs) {
      if (!coveredKeysBySeq.has(seq)) coveredKeysBySeq.set(seq, new Set());
      coveredKeysBySeq.get(seq)!.add(recordKeyOf(r.collection, r.id));
    }
  }

  const covers: BatchCover[] = [...coveredKeysBySeq.entries()].map(([seq, ids]) => ({
    seq,
    ids: [...ids]
  }));

  return { requests, covers };
}

/** Thin adapter over the PocketBase SDK's batch API. Deliberately does nothing else — no retry, no
 * classification (that's `classifyError`) — so it stays trivial to fake in tests. */
export async function sendBatch(
  pb: PocketBase,
  requests: SubRequest[]
): Promise<ServerRecord<Collection>[]> {
  const batch = pb.createBatch();
  for (const req of requests) {
    if (req.op === 'create') {
      batch.collection(req.collection).create({ id: req.id, ...req.fields });
    } else {
      batch.collection(req.collection).update(req.id, req.fields);
    }
  }
  const results = await batch.send();
  return results.map(r => r.body as ServerRecord<Collection>);
}

interface NestedResponse {
  status?: number;
  message?: string;
  data?: Record<string, { code?: string; message?: string }>;
}

function hasBatchRequestsData(
  data: unknown
): data is { requests: Record<string, { response?: NestedResponse }> } {
  return (
    !!data &&
    typeof data === 'object' &&
    'requests' in data &&
    !!(data as { requests?: unknown }).requests &&
    typeof (data as { requests?: unknown }).requests === 'object'
  );
}

/**
 * Classifies an error thrown by `sendBatch` per SYNC_DESIGN §11. Reads the *nested* sub-request response
 * when the outer status is 400 with `data.requests` — the outer batch status is always 400 on any
 * failure (`backend/CLAUDE.md`), so it's never itself informative.
 */
export function classifyError(err: unknown): SyncError {
  const status =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : 0;
  const message = (err as { message?: string })?.message ?? 'Unknown error';
  const isAbort = !!(err as { isAbort?: boolean })?.isAbort;

  if (isAbort || status === 0) {
    return { kind: 'network', status, message };
  }

  if (status >= 500) {
    return { kind: 'server', status, message };
  }

  if (status === 429) {
    return { kind: 'rateLimited', status, message };
  }

  if (status === 401) {
    return { kind: 'auth', status, message };
  }

  if (status === 403) {
    return { kind: 'forbidden', status, message };
  }

  if (status === 400) {
    const response = (err as { response?: { data?: unknown; message?: string } })?.response;
    const data = response?.data;

    if (hasBatchRequestsData(data)) {
      const entries = Object.entries(data.requests);
      const failing = entries.find(([, v]) => (v.response?.status ?? 0) >= 400) ?? entries[0];
      const [indexStr, entry] = failing;
      const nested = entry.response;
      const nestedStatus = nested?.status ?? 0;

      if (nestedStatus === 429) {
        return {
          kind: 'rateLimited',
          status: nestedStatus,
          message: nested?.message ?? message,
          subRequestIndex: Number(indexStr)
        };
      }

      if (nestedStatus === 400) {
        const fieldErrors = (nested as NestedResponse)?.data ?? {};
        // `tags.name` is the only unique field in the schema (DATA_MODEL §5.1's partial unique index on
        // `tags (user, name)`) — a `validation_not_unique` on `name` is the duplicate-tag-name race §12
        // exists to resolve. `id` is every collection's primary key: a `validation_not_unique` on `id`
        // means a create is resending an id that already exists — since ids are random and
        // client-generated (DATA_MODEL §1.8), that can only be this device's own earlier write landing
        // after its response was lost (§11's "lost-response retry"), whoever the existing record's owner
        // turns out to be (`backend/sync_behavior_test.go`'s
        // TestSyncBehaviorBatchRecreateExistingId* pins that both cases return the identical shape, so
        // there's nothing to branch on here). Any other field's `validation_not_unique` is a different,
        // permanent problem.
        const notUniqueField = Object.entries(fieldErrors).find(
          ([, v]) => v?.code === 'validation_not_unique'
        );
        if (notUniqueField && notUniqueField[0] === 'name') {
          return {
            kind: 'tagConflict',
            status: nestedStatus,
            message: nested?.message ?? message,
            subRequestIndex: Number(indexStr),
            field: notUniqueField[0]
          };
        }
        if (notUniqueField && notUniqueField[0] === 'id') {
          return {
            kind: 'alreadyExists',
            status: nestedStatus,
            message: nested?.message ?? message,
            subRequestIndex: Number(indexStr),
            field: notUniqueField[0]
          };
        }
        return {
          kind: 'permanent',
          status: nestedStatus,
          message: nested?.message ?? message,
          subRequestIndex: Number(indexStr),
          ...(notUniqueField ? { field: notUniqueField[0] } : {})
        };
      }

      if (nestedStatus === 403 || nestedStatus === 404) {
        return {
          kind: 'permanent',
          status: nestedStatus,
          message: nested?.message ?? message,
          subRequestIndex: Number(indexStr)
        };
      }

      // Any other nested status: treat conservatively as permanent so it gets isolated and surfaced
      // rather than retried forever.
      return {
        kind: 'permanent',
        status: nestedStatus,
        message: nested?.message ?? message,
        subRequestIndex: Number(indexStr)
      };
    }

    // Outer 400 without `data.requests`: not a batch-shaped failure at all (body too large, batch
    // disabled, malformed request) — a configuration problem, not a per-record one.
    return { kind: 'config', status, message: response?.message ?? message };
  }

  // Anything else outer (e.g. 404 for a route that doesn't exist) is treated as permanent.
  return { kind: 'permanent', status, message };
}

/**
 * §11's lost-response retry: rewrites a `create` sub-request that failed with `alreadyExists` (its id
 * collided with an existing record — per `classifyError`'s comment, that can only be this device's own
 * earlier write landing after its response was lost) into an `update` with the same fields, so the retry
 * confirms the write instead of failing forever.
 *
 * Drops `user` from the rewritten fields. Every user-owned collection's update rule already accepts
 * resending the same `user` value (`@request.body.user:isset = false || @request.body.user =
 * @request.auth.id` — checked against `migrations/175870000{1,2,3}_create_*.go`), so this isn't required
 * for the rule to pass; it's dropped because `user` is set once at create and never legitimately changes
 * on update, so there is nothing for a rewritten update to say about it.
 */
export function rewriteCreateAsUpdate(request: SubRequest): SubRequest {
  if (request.op !== 'create') return request;
  const { user: _user, ...fields } = request.fields;
  return { collection: request.collection, id: request.id, op: 'update', fields };
}

/**
 * Applies `rewriteCreateAsUpdate` to every sub-request an `alreadyExists` error points at
 * (`error.subRequestIndex`). A no-op for any other error kind, or one with no `subRequestIndex`.
 */
export function rewriteAlreadyExistsAsUpdate(
  requests: SubRequest[],
  error: SyncError
): SubRequest[] {
  if (error.kind !== 'alreadyExists' || error.subRequestIndex === undefined) return requests;
  const index = error.subRequestIndex;
  return requests.map((request, i) => (i === index ? rewriteCreateAsUpdate(request) : request));
}

/**
 * §11 isolation: resend one unit per "batch" at a time (via `trySend`, injected so tests don't need a
 * real transport) until one fails with a permanent error, returning it so the caller can quarantine it.
 * Resolves `null` once every unit has been resent without a permanent failure.
 */
export async function isolate(
  units: OutboxUnit[],
  trySend: (units: OutboxUnit[]) => Promise<'ok' | SyncError>
): Promise<{ failing: OutboxUnit; error: SyncError } | null> {
  for (const unit of units) {
    const result = await trySend([unit]);
    if (result !== 'ok') {
      return { failing: unit, error: result };
    }
  }
  return null;
}
