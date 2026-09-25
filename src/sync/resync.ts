// Resync (SYNC_DESIGN.md §10): every trigger funnels into one single-flight, 1 s debounced `resync()`. A
// trigger that arrives mid-run schedules exactly one more. Each run probes every collection, detects a
// server rollback (§10.3, saving a recovery slot), and does a full or delta refetch (§10.2), then replays
// the outbox — after a rollback too. `engine.ts` owns the state machine and wires this module's
// start/finish/error into it (and into `inbound.ts`'s pause/resume); this module never touches
// `MetaState` storage or the outbox directly — everything goes through the injected `ResyncDeps`.

import type PocketBase from 'pocketbase';
import { applyServerRecord, buildReplaceAll, toSyncCalls } from './overlay';
import type { RemoteSyncTarget } from './overlay';
import type { PendingView } from './outbox';
import type { ThingsData } from '../models/types';
import type { Collection, MetaState, ServerRecord, SyncError } from './types';

const COLLECTIONS: Collection[] = ['tasks', 'projects', 'tags'];
const DEBOUNCE_MS = 1000;
/** §10.1: "24 h since `lastFullSyncAt`". */
const FULL_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** §10.2: the delta filter's overlap, covering a batch's up-to-10 s transaction time. */
const DELTA_OVERLAP_MS = 30_000;

export type ResyncReason =
  'connect' | 'resume' | 'online' | 'periodic' | 'quarantine' | 'manual' | 'again';

export type ResyncOutcome =
  | { outcome: 'ok'; kind: 'full' | 'delta' }
  | { outcome: 'authRequired' }
  | { outcome: 'error'; error: SyncError };

export interface RecoverySlotSaved {
  reason: 'count-regressed' | 'cursor-regressed';
  serverCounts: Record<Collection, number>;
  knownCounts: Record<Collection, number>;
}

export interface ResyncTarget extends RemoteSyncTarget {
  replaceAll(data: ThingsData): void;
}

export interface ResyncDeps {
  pb: PocketBase;
  sync: ResyncTarget;
  outbox: PendingView;
  getMeta(): MetaState;
  setMeta(meta: MetaState): Promise<void>;
  getLocalData(): ThingsData;
  /** §10.3 step 1: saves a recovery slot (cache + outbox + counts) *before* the full refetch replaces
   * them. */
  saveRecoverySlot(input: RecoverySlotSaved): Promise<void>;
  /** §10.3 step 3 / §10.2's final "flush the outbox": always called once a run's data is applied,
   * including after a rollback recovery. */
  flushOutbox(): void;
  /** Called once per run, before the probe, so the engine can move to `syncing`. */
  onStart?(reason: ResyncReason): void;
  /** Called once per run with its result, so the engine can move to `idle`/`flushing`/`authRequired`/etc. */
  onResult(outcome: ResyncOutcome, reason: ResyncReason): void;
  /** Pause/resume `inbound.ts`'s event buffer around a run (§9's "buffered ... applied ... after"). */
  pauseInbound?(): void;
  resumeInbound?(): void;
  clock?: { now(): number };
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
  debounceMs?: number;
}

interface Probe {
  totalItems: number;
  maxUpdated: string;
}

async function probeCollection(pb: PocketBase, collection: Collection): Promise<Probe> {
  const result = await pb
    .collection(collection)
    .getList<ServerRecord<Collection>>(1, 1, { sort: '-updated' });
  return { totalItems: result.totalItems, maxUpdated: result.items[0]?.updated ?? '' };
}

function knownCountsOf(meta: MetaState): Record<Collection, number> {
  const counts: Record<Collection, number> = { tasks: 0, projects: 0, tags: 0 };
  for (const key of Object.keys(meta.records)) {
    const collection = key.slice(0, key.indexOf('/')) as Collection;
    if (collection in counts) counts[collection]++;
  }
  return counts;
}

/** Converts a `Date` to PocketBase's own filter-literal format (`YYYY-MM-DD HH:MM:SS.sssZ` — a space, not
 * `T`, per `backend/CLAUDE.md`/`sync_behavior_test.go`), so a filter built from it matches what the server
 * itself writes into `updated`. */
function toFilterTimestamp(d: Date): string {
  return d.toISOString().replace('T', ' ');
}

async function fetchFull(
  pb: PocketBase,
  collection: Collection
): Promise<ServerRecord<Collection>[]> {
  return pb.collection(collection).getFullList<ServerRecord<Collection>>({ sort: 'id' });
}

async function fetchDelta(
  pb: PocketBase,
  collection: Collection,
  cursor: string
): Promise<ServerRecord<Collection>[]> {
  const since = toFilterTimestamp(new Date(new Date(cursor).getTime() - DELTA_OVERLAP_MS));
  const filter = pb.filter('updated >= {:since}', { since });
  return pb
    .collection(collection)
    .getFullList<ServerRecord<Collection>>({ filter, sort: 'updated' });
}

async function runFull(deps: ResyncDeps): Promise<void> {
  const [tasks, projects, tags] = await Promise.all([
    fetchFull(deps.pb, 'tasks'),
    fetchFull(deps.pb, 'projects'),
    fetchFull(deps.pb, 'tags')
  ]);
  const { data, meta } = buildReplaceAll(
    {
      tasks: tasks as ServerRecord<'tasks'>[],
      projects: projects as ServerRecord<'projects'>[],
      tags: tags as ServerRecord<'tags'>[]
    },
    deps.outbox,
    deps.getLocalData()
  );
  deps.sync.replaceAll(data);
  await deps.setMeta(meta);
}

async function runDelta(deps: ResyncDeps, startMeta: MetaState): Promise<void> {
  let meta = startMeta;
  for (const collection of COLLECTIONS) {
    const cursor = meta.cursor[collection];
    const records = cursor
      ? await fetchDelta(deps.pb, collection, cursor)
      : await fetchFull(deps.pb, collection);
    for (const record of records) {
      const applied = applyServerRecord(meta, deps.outbox, collection, record);
      meta = applied.meta;
      toSyncCalls([applied.action], deps.sync);
    }
  }
  await deps.setMeta(meta);
}

/** Classifies an error from a plain GET (`getList`/`getFullList`), not a batch — there's no nested
 * `data.requests` shape to read here, just the outer status the SDK throws with. */
function classifyResyncError(err: unknown): SyncError {
  const status =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : 0;
  const message = (err as { message?: string })?.message ?? 'Unknown error';
  const isAbort = !!(err as { isAbort?: boolean })?.isAbort;
  if (isAbort || status === 0) return { kind: 'network', status, message };
  if (status >= 500) return { kind: 'server', status, message };
  if (status === 429) return { kind: 'rateLimited', status, message };
  if (status === 401) return { kind: 'auth', status, message };
  if (status === 403) return { kind: 'forbidden', status, message };
  return { kind: 'permanent', status, message };
}

async function performResync(deps: ResyncDeps): Promise<ResyncOutcome> {
  try {
    const meta = deps.getMeta();
    const knownCounts = knownCountsOf(meta);
    const probes: Record<Collection, Probe> = {} as Record<Collection, Probe>;
    for (const collection of COLLECTIONS) {
      probes[collection] = await probeCollection(deps.pb, collection);
    }

    let rollback: RecoverySlotSaved['reason'] | null = null;
    for (const collection of COLLECTIONS) {
      const probe = probes[collection];
      if (probe.totalItems < knownCounts[collection]) {
        rollback = 'count-regressed';
        break;
      }
      const cursor = meta.cursor[collection];
      if (cursor && probe.maxUpdated && probe.maxUpdated < cursor) {
        rollback = 'cursor-regressed';
        break;
      }
    }

    if (rollback) {
      const serverCounts: Record<Collection, number> = {
        tasks: probes.tasks.totalItems,
        projects: probes.projects.totalItems,
        tags: probes.tags.totalItems
      };
      await deps.saveRecoverySlot({ reason: rollback, serverCounts, knownCounts });
      await runFull(deps);
      deps.flushOutbox();
      return { outcome: 'ok', kind: 'full' };
    }

    const now = deps.clock?.now() ?? Date.now();
    const lastFull = meta.lastFullSyncAt ? new Date(meta.lastFullSyncAt).getTime() : null;
    const needFull = !lastFull || now - lastFull >= FULL_SYNC_INTERVAL_MS;

    if (needFull) {
      await runFull(deps);
    } else {
      await runDelta(deps, meta);
    }
    deps.flushOutbox();
    return { outcome: 'ok', kind: needFull ? 'full' : 'delta' };
  } catch (err) {
    const error = classifyResyncError(err);
    if (error.kind === 'auth') return { outcome: 'authRequired' };
    return { outcome: 'error', error };
  }
}

export interface ResyncScheduler {
  /** Debounced (1 s), single-flight trigger — a trigger during a run schedules exactly one more. */
  trigger(reason: ResyncReason): void;
  /** Bypasses the debounce (still single-flight): the sync panel's "Resync now" / a manual full refetch. */
  runNow(reason?: ResyncReason): void;
  stop(): void;
}

export function createResyncScheduler(deps: ResyncDeps): ResyncScheduler {
  const setTimeoutFn = deps.setTimeoutFn ?? setTimeout;
  const clearTimeoutFn = deps.clearTimeoutFn ?? clearTimeout;
  const debounceMs = deps.debounceMs ?? DEBOUNCE_MS;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let pendingReason: ResyncReason | null = null;
  let stopped = false;

  async function runOnce(reason: ResyncReason): Promise<void> {
    running = true;
    deps.onStart?.(reason);
    deps.pauseInbound?.();
    try {
      const result = await performResync(deps);
      if (!stopped) deps.onResult(result, reason);
    } finally {
      deps.resumeInbound?.();
      running = false;
      if (pendingReason && !stopped) {
        const next = pendingReason;
        pendingReason = null;
        trigger(next);
      }
    }
  }

  function trigger(reason: ResyncReason): void {
    if (stopped) return;
    if (running) {
      pendingReason = reason;
      return;
    }
    if (timer) return; // already debounced-pending
    timer = setTimeoutFn(() => {
      timer = null;
      void runOnce(reason);
    }, debounceMs);
  }

  function runNow(reason: ResyncReason = 'manual'): void {
    if (stopped) return;
    if (timer) {
      clearTimeoutFn(timer);
      timer = null;
    }
    if (running) {
      pendingReason = reason;
      return;
    }
    void runOnce(reason);
  }

  function stop(): void {
    stopped = true;
    if (timer) {
      clearTimeoutFn(timer);
      timer = null;
    }
  }

  return { trigger, runNow, stop };
}

/** §10.1's "after a quarantine": targeted refetch of specific ids, each passed through the overlay like
 * any other inbound record. A record the server no longer shows this user (denied or genuinely gone —
 * `backend/CLAUDE.md`'s "a 404 means denied or missing, never specifically deleted") has no server record
 * to overlay, so it's removed from the store directly instead — the closest thing to "show the server's
 * truth" when the truth is "nothing here". */
export async function refetchIds(
  deps: Pick<ResyncDeps, 'pb' | 'outbox' | 'getMeta' | 'setMeta'> & { sync: RemoteSyncTarget },
  ids: Array<{ collection: Collection; id: string }>
): Promise<void> {
  let meta = deps.getMeta();
  for (const { collection, id } of ids) {
    try {
      const record = await deps.pb.collection(collection).getOne<ServerRecord<Collection>>(id);
      const applied = applyServerRecord(meta, deps.outbox, collection, record);
      meta = applied.meta;
      toSyncCalls([applied.action], deps.sync);
    } catch {
      deps.sync.applyRemoteDelete(collection, id);
    }
  }
  await deps.setMeta(meta);
}
