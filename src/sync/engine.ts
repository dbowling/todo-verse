// The sync engine (SYNC_DESIGN.md §14): wires every pure module (`outbox`, `batch`, `budget`, `overlay`)
// and every stateful one (`inbound`, `resync`, `tagMerge`, `auth`) into the state machine described there,
// plus the §8 flush loop. Every side effect — the PocketBase client, storage, the store's `sync` handle,
// the clock/timers, randomness, and the `online`/`visibilitychange`/`pagehide` event sources — is injected
// through `SyncEngineOptions`, so the whole thing is unit-testable with fakes and fake timers.
//
// `src/sync/CLAUDE.md`'s hard rules apply throughout: the outbox is written before anything is sent
// (`Outbox.enqueue` is awaited in `onLocalChange`), every inbound record passes through
// `overlay.applyServerRecord` before it reaches the store, and a `sync.*` (remote) action is never allowed
// to produce another `onLocalChange` — that invariant lives in `ThingsProvider`/`reducer.ts` already, this
// module just never calls `onLocalChange` itself.

import type PocketBase from 'pocketbase';
import {
  handleUnauthorized,
  startAuthRefreshSchedule,
  type AuthSchedule,
  type Clock as AuthClock
} from './auth';
import { classifyError, isolate, planBatch, sendBatch, type BatchPlan } from './batch';
import { backoffDelay, RateBudget } from './budget';
import { createInbound, type InboundController } from './inbound';
import { applyServerRecord, toSyncCalls } from './overlay';
import { Outbox, QuarantineStore } from './outbox';
import { CacheStore, EMPTY_META, MetaStore, RecoveryStore } from './persist';
import {
  createResyncScheduler,
  refetchIds,
  type ResyncOutcome,
  type ResyncScheduler
} from './resync';
import { buildUndoChanges, listRecentlyDeleted } from './recentlyDeleted';
import { resolveTagConflict } from './tagMerge';
import type { KeyValueStore } from './storage/types';
import { toWireChanges } from './wire';
import { generateId } from '../state/id';
import type { ThingsSync, LocalChangeEvent, DataChangeOrigin } from '../state/ThingsProvider';
import type { ThingsData } from '../models/types';
import type {
  Collection,
  MetaState,
  OutboxUnit,
  QuarantineEntry,
  RecentlyDeletedEntry,
  RecoverySlot,
  ServerRecord,
  SyncError
} from './types';

export type SyncPhase =
  | 'signedOut'
  | 'starting'
  | 'connecting'
  | 'syncing'
  | 'idle'
  | 'flushing'
  | 'backoff'
  | 'offline'
  | 'authRequired'
  | 'paused';

export interface SyncStatus {
  phase: SyncPhase;
  pending: number;
  quarantined: number;
  recoveries: number;
  lastSyncedAt: string | null;
  nextRetryAt: string | null;
  lastError: SyncError | null;
}

export interface SyncLogEntry {
  at: string;
  message: string;
}

export interface SyncSnapshot {
  status: SyncStatus;
  outbox: OutboxUnit[];
  /** Seqs from `outbox` currently on the wire (§8.3) — the rest of `outbox` is queued, waiting its turn.
   * Read by the sync panel's "Waiting to upload" section (§14, built in B5b.7). */
  inFlightSeqs: number[];
  quarantine: QuarantineEntry[];
  recovery: RecoverySlot[];
  log: SyncLogEntry[];
}

const MAX_LOG_ENTRIES = 200;
const FLUSH_DEBOUNCE_MS = 500;
const FLUSH_MAX_WAIT_MS = 2000;
const CACHE_DEBOUNCE_MS = 250;
const MAX_REQUESTS_PER_BATCH = 200;

export interface SyncEngineOptions {
  pb: PocketBase;
  store: KeyValueStore;
  userId: string;
  sync: ThingsSync;
  getLocalData(): ThingsData;
  clock?: AuthClock;
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
  random?: () => number;
  isOnline?(): boolean;
  addOnlineListener?(fn: () => void): () => void;
  addOfflineListener?(fn: () => void): () => void;
  /** Fires whenever the page becomes visible again after being hidden — the caller (this engine) decides
   * whether it's been hidden long enough to matter (§10.1: "visible after ≥ 30 s hidden"). */
  addVisibilityListener?(fn: () => void): () => void;
  addPagehideListener?(fn: () => void): () => void;
  flushDebounceMs?: number;
  flushMaxWaitMs?: number;
  cacheDebounceMs?: number;
  generateSlotId?(): string;
}

function defaultIsOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine;
}

function noopListener(): () => void {
  return () => {};
}

/**
 * `SyncEngine`: the state machine and flush loop of SYNC_DESIGN.md §4/§8/§14. Construct it once per signed-
 * in session (one per `SyncedApp` mount); `start()` loads persisted state and connects, `stop()` tears
 * everything down (logout, unmount).
 */
export class SyncEngine {
  private readonly pb: PocketBase;
  private readonly store: KeyValueStore;
  private readonly userId: string;
  private readonly syncTarget: ThingsSync;
  private readonly getLocalData: () => ThingsData;
  private readonly clock: AuthClock;
  private readonly setTimeoutFn: typeof setTimeout;
  private readonly clearTimeoutFn: typeof clearTimeout;
  private readonly random: () => number;
  private readonly isOnlineFn: () => boolean;
  private readonly generateSlotId: () => string;
  private readonly flushDebounceMs: number;
  private readonly flushMaxWaitMs: number;
  private readonly cacheDebounceMs: number;

  private outbox!: Outbox;
  private readonly quarantineStore: QuarantineStore;
  private readonly metaStore: MetaStore;
  private readonly cacheStore: CacheStore;
  private readonly recoveryStore: RecoveryStore;
  private readonly rateBudget: RateBudget;

  private meta: MetaState = EMPTY_META;
  private quarantine: QuarantineEntry[] = [];
  private recovery: RecoverySlot[] = [];
  private log: SyncLogEntry[] = [];

  private phase: SyncPhase = 'signedOut';
  private lastSyncedAt: string | null = null;
  private lastError: SyncError | null = null;
  private nextRetryAt: string | null = null;

  private inbound: InboundController | null = null;
  private resync: ResyncScheduler | null = null;
  private authSchedule: AuthSchedule | null = null;

  /** Realtime's own retry loop (B5b's follow-up fix): set while `connectRealtime()` is awaiting one
   * subscribe attempt, so `retryRealtimeNow()` (and a stray second call to `connectRealtime` itself) never
   * starts a second one concurrently — see the "no double subscription" note on `retryRealtimeNow`. */
  private connectingRealtime = false;
  /** Non-null exactly while a realtime retry is scheduled and hasn't fired yet — `retryRealtimeNow()` uses
   * this (not the engine phase) to decide whether there's anything to short-circuit: once a subscribe
   * succeeds this is cleared and `online`/visible events go back to only triggering a resync, leaving the
   * SDK's own reconnect (which keeps working forever once it's connected once) alone. */
  private realtimeRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private realtimeRetryAttempts = 0;

  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private firstQueuedAt: number | null = null;
  private sending = false;
  private sendAttempts = 0;
  private backoffTimer: ReturnType<typeof setTimeout> | null = null;
  private cacheTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingCacheData: ThingsData | null = null;
  private stopped = false;
  /** Bumped by `stop()`; a `start()` in flight when that happens checks this after each await and bails
   * out without side effects — makes `start()`/`stop()` safe to call back-to-back the way React
   * StrictMode's mount → cleanup → mount does. */
  private generation = 0;

  private readonly listeners = new Set<() => void>();
  /** F4 (FEATURE_FLAGS.md §3): listeners for this engine's own `PB_CONNECT` (see the `onConnect` callback
   * passed to `createInbound` in `start()`), so a caller outside the engine — the feature-flags PocketBase
   * source — can refetch "the same way sync does" without the engine knowing anything about flags. */
  private readonly connectListeners = new Set<() => void>();
  private snapshot: SyncSnapshot;
  private removeListeners: Array<() => void> = [];

  constructor(options: SyncEngineOptions) {
    this.pb = options.pb;
    this.store = options.store;
    this.userId = options.userId;
    this.syncTarget = options.sync;
    this.getLocalData = options.getLocalData;
    this.clock = options.clock ?? { now: () => Date.now() };
    // Wrapped, not stored bare: browsers throw "Illegal invocation" when `setTimeout` is called as a method
    // of another object (`this.setTimeoutFn(...)`), which Node tolerates, so the unit tests can't catch it.
    this.setTimeoutFn =
      options.setTimeoutFn ??
      (((fn: () => void, ms?: number) => setTimeout(fn, ms)) as typeof setTimeout);
    this.clearTimeoutFn = options.clearTimeoutFn ?? (timer => clearTimeout(timer));
    this.random = options.random ?? Math.random;
    this.isOnlineFn = options.isOnline ?? defaultIsOnline;
    this.generateSlotId = options.generateSlotId ?? generateId;
    this.flushDebounceMs = options.flushDebounceMs ?? FLUSH_DEBOUNCE_MS;
    this.flushMaxWaitMs = options.flushMaxWaitMs ?? FLUSH_MAX_WAIT_MS;
    this.cacheDebounceMs = options.cacheDebounceMs ?? CACHE_DEBOUNCE_MS;

    this.quarantineStore = new QuarantineStore(this.store, this.userId);
    this.metaStore = new MetaStore(this.store, this.userId);
    this.cacheStore = new CacheStore(this.store, this.userId);
    this.recoveryStore = new RecoveryStore(this.store, this.userId);
    this.rateBudget = new RateBudget(() => this.clock.now());

    const removeOnline = (options.addOnlineListener ?? noopListener)(() => this.handleOnline());
    const removeOffline = (options.addOfflineListener ?? noopListener)(() => this.handleOffline());
    const removeVisibility = (options.addVisibilityListener ?? noopListener)(() =>
      this.handleVisible()
    );
    const removePagehide = (options.addPagehideListener ?? noopListener)(() =>
      this.flushCacheNow()
    );
    this.removeListeners = [removeOnline, removeOffline, removeVisibility, removePagehide];

    this.snapshot = this.buildSnapshot();
  }

  // -- Public API --------------------------------------------------------

  async start(): Promise<void> {
    const generation = ++this.generation;
    this.stopped = false;
    this.setPhase('starting');
    this.addLog('starting');

    const { outbox, unmigratable } = await Outbox.open(this.store, this.userId);
    if (generation !== this.generation) return; // superseded by a stop() while this was loading
    this.outbox = outbox;
    if (unmigratable !== null) {
      await this.quarantineStore.addRaw(
        unmigratable,
        { kind: 'permanent', status: 0, message: 'outbox failed to load/migrate' },
        this.now()
      );
    }
    this.meta = await this.metaStore.load();
    this.quarantine = await this.quarantineStore.list();
    this.recovery = await this.recoveryStore.list();

    this.authSchedule = startAuthRefreshSchedule(this.pb, {
      clock: this.clock,
      onEvent: event => {
        if (event.type === 'authRequired') this.enterAuthRequired(undefined);
      }
    });

    this.resync = createResyncScheduler({
      pb: this.pb,
      sync: this.syncTarget,
      outbox: this.outbox,
      getMeta: () => this.meta,
      setMeta: async meta => {
        this.meta = meta;
        await this.metaStore.save(meta);
      },
      getLocalData: this.getLocalData,
      saveRecoverySlot: async input => {
        const slot = await this.recoveryStore.add(
          { ...input, data: this.getLocalData(), outbox: this.outbox.units() },
          this.generateSlotId(),
          this.now()
        );
        this.recovery = [slot, ...this.recovery].slice(0, 5);
        this.addLog(`recovery slot saved (${input.reason})`);
      },
      flushOutbox: () => this.scheduleFlush(true),
      onStart: () => {
        this.setPhase('syncing');
      },
      onResult: (outcome: ResyncOutcome) => this.handleResyncResult(outcome),
      pauseInbound: () => this.inbound?.pauseForResync(),
      resumeInbound: () => this.inbound?.resumeAfterResync(),
      clock: this.clock,
      setTimeoutFn: this.setTimeoutFn,
      clearTimeoutFn: this.clearTimeoutFn
    });

    this.inbound = createInbound({
      pb: this.pb,
      applyRecord: (collection, record) => this.applyInboundRecord(collection, record),
      onConnect: () => {
        this.addLog('PB_CONNECT');
        this.realtimeRetryAttempts = 0;
        if (this.realtimeRetryTimer) {
          this.clearTimeoutFn(this.realtimeRetryTimer);
          this.realtimeRetryTimer = null;
        }
        this.resync?.trigger('connect');
        for (const listener of this.connectListeners) listener();
      }
    });

    this.setPhase('connecting');
    // Kick a flush attempt directly rather than relying solely on a successful realtime connect triggering
    // a resync that then flushes (§10.1's `PB_CONNECT` trigger, `resync.ts`'s `flushOutbox`) — that's how a
    // pre-existing outbox normally gets sent on startup, but if realtime never connects (see
    // `connectRealtime` below) nothing would ever call it. A server that's unreachable over realtime but
    // still answers ordinary HTTP should still let a queued edit through on its own backoff.
    if (this.outbox.size > 0) this.scheduleFlush(true);

    await this.connectRealtime(generation);
    if (generation !== this.generation) {
      // A stop() landed while the realtime subscriptions were still being set up — tear them back down
      // rather than leaving a superseded engine instance's sockets open.
      await this.inbound.stop();
      return;
    }
    this.emit();
  }

  async stop(): Promise<void> {
    this.generation++;
    this.stopped = true;
    this.resync?.stop();
    if (this.realtimeRetryTimer) {
      this.clearTimeoutFn(this.realtimeRetryTimer);
      this.realtimeRetryTimer = null;
    }
    this.realtimeRetryAttempts = 0;
    await this.inbound?.stop();
    this.authSchedule?.stop();
    if (this.flushTimer) this.clearTimeoutFn(this.flushTimer);
    if (this.backoffTimer) this.clearTimeoutFn(this.backoffTimer);
    if (this.cacheTimer) this.clearTimeoutFn(this.cacheTimer);
    for (const remove of this.removeListeners) remove();
    this.setPhase('signedOut');
  }

  /** `ThingsProvider.onLocalChange`: maps to `WireChange`s and awaits the durable outbox write before
   * returning (§4 rule 3) — the caller must `await` this before it's safe to assume the edit is durable. */
  async onLocalChange(event: LocalChangeEvent): Promise<void> {
    const changes = toWireChanges(event.changes, { userId: this.userId, now: this.now() });
    await this.outbox.enqueue(event.action.type, changes, this.now());
    this.emit();
    this.scheduleFlush(false);
  }

  /** `ThingsProvider.onDataChange`: debounces the cache write 250 ms; always saves for both local and
   * remote origin (§7). */
  onDataChange(data: ThingsData, _origin: DataChangeOrigin): void {
    this.pendingCacheData = data;
    if (this.cacheTimer) this.clearTimeoutFn(this.cacheTimer);
    this.cacheTimer = this.setTimeoutFn(() => {
      this.cacheTimer = null;
      void this.flushCacheNow();
    }, this.cacheDebounceMs);
  }

  /** Best-effort synchronous-ish flush for `pagehide` (§7/§8.4). */
  flushCacheNow(): void {
    if (this.pendingCacheData === null) return;
    const data = this.pendingCacheData;
    this.pendingCacheData = null;
    void this.cacheStore.save(data, this.now());
  }

  resyncNow(): void {
    this.resync?.runNow('manual');
  }

  retryNow(): void {
    if (this.backoffTimer) {
      this.clearTimeoutFn(this.backoffTimer);
      this.backoffTimer = null;
    }
    this.setPhase(this.outbox?.size > 0 ? 'flushing' : 'idle');
    void this.attemptSend();
  }

  async retryQuarantined(seq: number): Promise<void> {
    const index = this.quarantine.findIndex(e => e.unit.seq === seq);
    if (index === -1) return;
    const [entry] = this.quarantine.splice(index, 1);
    await this.quarantineStore.remove(seq);
    await this.outbox.requeue(entry.unit);
    this.emit();
    this.scheduleFlush(true);
  }

  async discardQuarantined(seq: number): Promise<void> {
    this.quarantine = this.quarantine.filter(e => e.unit.seq !== seq);
    await this.quarantineStore.remove(seq);
    this.emit();
  }

  /** B7.2: drops a recovery slot the user has exported (or doesn't need). */
  async discardRecoverySlot(id: string): Promise<void> {
    this.recovery = this.recovery.filter(slot => slot.id !== id);
    await this.recoveryStore.discard(id);
    this.emit();
  }

  /** B7.2 / SYNC_DESIGN §10.3 step 4: dismisses the one-time "server went back in time" notice for one
   * slot, persisted so it doesn't reappear on the next load. The slot itself (and its place in the
   * Recovery section) is unaffected — only the banner. */
  async dismissRecoveryBanner(id: string): Promise<void> {
    this.recovery = await this.recoveryStore.markBannerDismissed(id);
    this.emit();
  }

  /** B7.3 (§6.1/D14): tombstones from the last 24 h, fetched live from the server — these never enter
   * `ThingsData` (§6), so there's nothing to read locally. */
  async listRecentlyDeleted(now: Date): Promise<RecentlyDeletedEntry[]> {
    return listRecentlyDeleted(this.pb, now);
  }

  /** B7.3: undoes one recent delete. This is a local write — the tombstone field is cleared through the
   * outbox like any other edit — but it doesn't come from a reducer action (tombstone fields never enter
   * `ThingsData`, so there's no `onLocalChange` to hook), hence this dedicated engine method rather than
   * something dispatched through `ThingsProvider`. `buildUndoChanges` implements §6.1's cascading rules
   * (a project undo also restores the tasks purged with it; a task undo also restores its still-purged
   * project); a tag undo whose name was reused fails server-side and surfaces as an ordinary quarantine
   * entry, same as any other rejected write — nothing here needs to special-case it. */
  async undoDelete(collection: Collection, id: string): Promise<void> {
    const changes = await buildUndoChanges(this.pb, collection, id);
    if (changes.length === 0) return;
    await this.outbox.enqueue('UNDO_DELETE', changes, this.now());
    this.emit();
    this.scheduleFlush(true);
  }

  /** B6 / D8's "Log out": clears only the token — the outbox, cache, meta, quarantine and recovery slots
   * are all untouched (§13). Tears down the flush loop, realtime subscription, resync scheduler and auth
   * refresh schedule the same way `stop()` does (nothing useful can run unauthenticated), then relabels
   * the resting phase `authRequired` rather than `signedOut` so `SyncedApp`'s login screen (full-screen or
   * overlay, depending on whether anything is mounted underneath) shows itself the same way it would for
   * an unexpected token expiry — from the UI's point of view "I logged out" and "my session died" are the
   * same prompt. `resumeAfterSignIn()` (same user) or a fresh `SyncEngine` (a different user, its own
   * namespace) is how this is left. */
  async logout(): Promise<void> {
    await this.stop();
    this.pb.authStore.clear();
    this.setPhase('authRequired');
  }

  /** B6 / D8's "Log out and erase": also deletes this user's entire `toverse.sync.v1.<userId>.*`
   * namespace (cache, outbox, meta, quarantine, recovery — `storage/types.ts`'s `syncKey`). Callers
   * (`SyncedApp`/the dev menu) are responsible for warning first and offering an export when the outbox or
   * quarantine isn't empty (§13's "it warns first and offers Export") — this method itself always erases
   * unconditionally once called, using the snapshot taken before `stop()` tears anything down. */
  async logoutAndErase(): Promise<void> {
    await this.stop();
    this.pb.authStore.clear();
    const prefix = `toverse.sync.v1.${this.userId}.`;
    for (const key of await this.store.keys(prefix)) {
      await this.store.delete(key);
    }
    this.setPhase('authRequired');
  }

  /** B6 / D8: resumes after a sign-in as the **same** user this engine was constructed for — after
   * `logout()`, or after the session fell into `authRequired` on its own (an expired/revoked token, §13).
   * A **different** user gets its own namespace and its own engine instance instead (`SyncedApp` remounts
   * rather than calling this) — see SYNC_DESIGN.md §13's "a different user gets its own namespace". Simply
   * re-runs `start()`, which reloads the (untouched) outbox/meta/quarantine/recovery from storage and
   * reconnects — resuming any queued writes exactly as if the app had just been reopened while already
   * signed in. */
  async resumeAfterSignIn(): Promise<void> {
    await this.start();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** F4: fires on every `PB_CONNECT` this engine's own inbound connection sees, including the first —
   * exactly the same trigger `resync.ts` uses (§10.1) — so a caller can recover from a dropped connection
   * "the same way sync does" without depending on the engine's internal state machine at all. Returns an
   * unsubscribe function. */
  onConnect(listener: () => void): () => void {
    this.connectListeners.add(listener);
    return () => this.connectListeners.delete(listener);
  }

  getSnapshot(): SyncSnapshot {
    return this.snapshot;
  }

  // -- Internal: time / logging -------------------------------------------

  private now(): Date {
    return new Date(this.clock.now());
  }

  private addLog(message: string): void {
    this.log = [...this.log, { at: this.now().toISOString(), message }].slice(-MAX_LOG_ENTRIES);
  }

  private setPhase(phase: SyncPhase): void {
    if (this.phase === phase) {
      this.emit();
      return;
    }
    this.phase = phase;
    this.addLog(`phase -> ${phase}`);
    this.emit();
  }

  private buildSnapshot(): SyncSnapshot {
    return {
      status: {
        phase: this.phase,
        pending: this.outbox?.size ?? 0,
        quarantined: this.quarantine.length,
        recoveries: this.recovery.length,
        lastSyncedAt: this.lastSyncedAt,
        nextRetryAt: this.nextRetryAt,
        lastError: this.lastError
      },
      outbox: this.outbox?.units() ?? [],
      inFlightSeqs: this.outbox?.inFlightSeqs() ?? [],
      quarantine: [...this.quarantine],
      recovery: [...this.recovery],
      log: [...this.log]
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener();
  }

  // -- Internal: online/offline --------------------------------------------

  private handleOnline(): void {
    if (this.phase === 'offline') this.setPhase('connecting');
    this.retryRealtimeNow();
    this.resync?.trigger('online');
    if (this.outbox?.size > 0) this.scheduleFlush(true);
  }

  private handleOffline(): void {
    if (this.phase !== 'signedOut' && this.phase !== 'authRequired') {
      this.setPhase('offline');
    }
  }

  /** `visibilitychange` → visible (§10.1's "visible after ≥ 30 s hidden" — the listener itself decides
   * that threshold; this just reacts). Same idea as `handleOnline`: nudge a stalled realtime retry, on top
   * of the existing resync trigger. */
  private handleVisible(): void {
    this.retryRealtimeNow();
    this.resync?.trigger('resume');
  }

  // -- Internal: realtime connect + retry (B5b follow-up) ------------------

  /** Attempts one realtime subscribe (`inbound.start()`, never rejects — see `inbound.ts`). On success,
   * clears any pending retry and resets the attempt counter, so a later disconnect starts its backoff back
   * at the first step. On failure, schedules a retry (`scheduleRealtimeRetry`). Guarded by
   * `connectingRealtime` and the `generation` passed in, so a stale timer from a superseded engine
   * `start()`/`stop()` cycle can't run a subscribe attempt after the fact. */
  private async connectRealtime(generation: number): Promise<void> {
    if (this.connectingRealtime) return;
    if (!this.inbound || this.stopped || generation !== this.generation) return;
    this.connectingRealtime = true;
    let ok: boolean;
    try {
      ok = await this.inbound.start();
    } finally {
      this.connectingRealtime = false;
    }
    if (this.stopped || generation !== this.generation) return;
    if (ok) {
      this.realtimeRetryAttempts = 0;
      if (this.realtimeRetryTimer) {
        this.clearTimeoutFn(this.realtimeRetryTimer);
        this.realtimeRetryTimer = null;
      }
      // Mirrors `handleOnline`'s `offline -> connecting` step (§14's diagram) for a retry that succeeds on
      // its own, rather than leaving the phase at `offline` until the debounced resync's `onStart` moves it
      // to `syncing` a beat later. A no-op the first time through (phase is already `connecting`).
      if (this.phase === 'offline') this.setPhase('connecting');
      return;
    }
    this.scheduleRealtimeRetry(generation);
  }

  /** The initial connect (or any later disconnect the SDK itself won't retry, `inbound.ts`'s module
   * comment) failed: move to `offline` (§14's `connecting --> offline: connect fails`) and retry the
   * subscription on the same transient backoff schedule a failed send uses (§8.4/§11's 1 s → 60 s cap,
   * full jitter) — `backoffDelay('transient', …)`. Deliberately does *not* touch `attemptSend`'s gating:
   * that no longer blocks on `offline` (see its comment) so a queued edit keeps flushing over plain HTTP
   * the whole time realtime is down. */
  private scheduleRealtimeRetry(generation: number): void {
    if (this.stopped || generation !== this.generation) return;
    this.setPhase('offline');
    this.addLog('realtime subscribe failed; retrying');
    const delay = backoffDelay('transient', this.realtimeRetryAttempts, this.random);
    this.realtimeRetryAttempts++;
    this.nextRetryAt = new Date(this.clock.now() + delay).toISOString();
    if (this.realtimeRetryTimer) this.clearTimeoutFn(this.realtimeRetryTimer);
    this.realtimeRetryTimer = this.setTimeoutFn(() => {
      this.realtimeRetryTimer = null;
      void this.connectRealtime(generation);
    }, delay);
    this.emit();
  }

  /** `online`/becoming-visible: if a realtime retry is currently waiting out its backoff, jump straight to
   * trying now instead of the rest of the delay. A no-op once realtime is connected (`realtimeRetryTimer`
   * is only non-null between a failed attempt and its retry) — that's the "don't double-subscribe if the
   * SDK's own reconnect kicks in later" rule: once we're connected, the SDK's own `RealtimeService` keeps
   * itself alive forever on its own short reconnect intervals, and nothing here should compete with that by
   * calling `subscribe()` again. */
  private retryRealtimeNow(): void {
    if (this.stopped || !this.inbound) return;
    if (this.realtimeRetryTimer === null) return;
    this.clearTimeoutFn(this.realtimeRetryTimer);
    this.realtimeRetryTimer = null;
    void this.connectRealtime(this.generation);
  }

  // -- Internal: inbound / resync -----------------------------------------

  private applyInboundRecord(collection: Collection, record: ServerRecord<Collection>): void {
    const { meta, action } = applyServerRecord(this.meta, this.outbox, collection, record);
    this.meta = meta;
    void this.metaStore.save(meta);
    toSyncCalls([action], this.syncTarget);
  }

  private handleResyncResult(outcome: ResyncOutcome): void {
    this.recovery = this.recovery; // recovery slots already updated by saveRecoverySlot
    if (outcome.outcome === 'authRequired') {
      this.enterAuthRequired(undefined);
      return;
    }
    if (outcome.outcome === 'error') {
      this.lastError = outcome.error;
      this.addLog(`resync failed: ${outcome.error.kind}`);
      if (outcome.error.kind === 'network' || outcome.error.kind === 'server') {
        this.setPhase(this.isOnlineFn() ? 'backoff' : 'offline');
        if (this.isOnlineFn()) this.scheduleBackoffRetry('transient');
      } else if (outcome.error.kind === 'rateLimited') {
        this.setPhase('backoff');
        this.scheduleBackoffRetry('rateLimited');
      } else {
        this.setPhase('paused');
      }
      return;
    }
    this.lastSyncedAt = this.now().toISOString();
    this.lastError = null;
    if (this.outbox.size > 0) {
      this.setPhase('flushing');
      void this.attemptSend();
    } else {
      this.setPhase('idle');
    }
  }

  private enterAuthRequired(error: SyncError | undefined): void {
    this.lastError = error ?? this.lastError;
    this.setPhase('authRequired');
  }

  // -- Internal: flush loop (§8) --------------------------------------------

  private scheduleFlush(immediate: boolean): void {
    if (!this.outbox || this.outbox.size === 0) return;
    if (this.phase === 'authRequired' || this.phase === 'paused' || this.phase === 'signedOut')
      return;

    const now = this.clock.now();
    if (this.firstQueuedAt === null) this.firstQueuedAt = now;
    if (this.flushTimer) this.clearTimeoutFn(this.flushTimer);

    const delay = immediate
      ? 0
      : Math.max(0, Math.min(this.flushDebounceMs, this.firstQueuedAt + this.flushMaxWaitMs - now));

    this.flushTimer = this.setTimeoutFn(() => {
      this.flushTimer = null;
      if (this.phase === 'idle') this.setPhase('flushing');
      void this.attemptSend();
    }, delay);
  }

  /** `minDelayMs` floors the computed delay — used when nothing was actually sent (the create budget was
   * simply 0, §8.4), so a test's `random: () => 0` (which collapses the real backoff schedule to ~0ms,
   * see `sync.int.test.ts`'s `FAST_ENGINE`) can't turn this into a tight synchronous retry loop while the
   * budget slowly refills. A real failed send still backs off on the unmodified §11 schedule. */
  private scheduleBackoffRetry(kind: 'transient' | 'rateLimited', minDelayMs = 0): void {
    const delay = Math.max(minDelayMs, backoffDelay(kind, this.sendAttempts, this.random));
    this.nextRetryAt = new Date(this.clock.now() + delay).toISOString();
    if (this.backoffTimer) this.clearTimeoutFn(this.backoffTimer);
    this.backoffTimer = this.setTimeoutFn(() => {
      this.backoffTimer = null;
      this.nextRetryAt = null;
      this.setPhase('flushing');
      void this.attemptSend();
    }, delay);
    this.emit();
  }

  private async attemptSend(): Promise<void> {
    if (this.sending || this.stopped) return;
    if (!this.outbox || this.outbox.size === 0) {
      this.firstQueuedAt = null;
      if (this.phase === 'flushing') this.setPhase('idle');
      return;
    }
    // Deliberately doesn't gate on `offline`: that phase now also covers "realtime subscribe failed but
    // HTTP might still work" (`scheduleRealtimeRetry`), and a queued edit should keep trying to flush over
    // plain HTTP the whole time realtime is down, not wait for it to reconnect. A genuinely offline attempt
    // just fails fast into `classifyError`'s `network` case below, same as it always has.
    if (this.phase === 'authRequired' || this.phase === 'paused') return;

    const plan = planBatch(this.outbox.units(), {
      maxRequests: MAX_REQUESTS_PER_BATCH,
      createsRemaining: this.rateBudget.createsRemaining()
    });
    if (!plan) {
      this.scheduleBackoffRetry('rateLimited', 200);
      return;
    }
    if (plan.requests.length === 0) {
      // Everything canceled out (create+tombstone) — nothing to send, just drop it and continue.
      await this.outbox.confirm(plan.covers);
      void this.attemptSend();
      return;
    }
    if (!this.rateBudget.canSend(plan)) {
      const wait = this.rateBudget.msUntilSendable(plan);
      this.nextRetryAt = new Date(this.clock.now() + wait).toISOString();
      if (this.flushTimer) this.clearTimeoutFn(this.flushTimer);
      this.flushTimer = this.setTimeoutFn(() => {
        this.flushTimer = null;
        void this.attemptSend();
      }, wait);
      this.emit();
      return;
    }

    this.sending = true;
    if (this.phase !== 'flushing') this.setPhase('flushing');
    this.rateBudget.consume(plan);
    const seqs = plan.covers.map(c => c.seq);
    this.outbox.markInFlight(seqs);

    try {
      const records = await sendBatch(this.pb, plan.requests);
      this.outbox.clearInFlight();
      await this.outbox.confirm(plan.covers);

      let meta = this.meta;
      plan.requests.forEach((request, i) => {
        const record = records[i];
        if (!record) return;
        const applied = applyServerRecord(meta, this.outbox, request.collection, record);
        meta = applied.meta;
        toSyncCalls([applied.action], this.syncTarget);
      });
      this.meta = meta;
      await this.metaStore.save(meta);

      this.sendAttempts = 0;
      this.lastError = null;
      this.lastSyncedAt = this.now().toISOString();
      this.sending = false;
      this.emit();

      if (this.outbox.size > 0) {
        void this.attemptSend();
      } else {
        this.firstQueuedAt = null;
        this.setPhase('idle');
      }
    } catch (err) {
      this.outbox.clearInFlight();
      this.sending = false;
      await this.handleSendError(plan, err);
    }
  }

  /** §11's rate-limited retry, continued: `classifyError`'s `subRequestIndex` for a nested 429 points at
   * the sub-request that tripped the real server-side limit — every same-collection, same-kind
   * (create/other) sub-request *before* it in `plan.requests` is how many actually fit (§8.2's fixed send
   * order groups them contiguously, so this is a simple prefix count). Feeds `RateBudget.recordRateLimited`
   * so the next `planBatch` call sizes itself to what the server just told us, instead of resending the
   * identical oversized batch and looping on 429 forever. A no-op for an outer 429 (the shared `/api/batch`
   * limit, not a per-collection one — nothing to learn per-collection from that). */
  private learnFromRateLimit(plan: BatchPlan, error: SyncError): void {
    if (error.subRequestIndex === undefined) return;
    const failing = plan.requests[error.subRequestIndex];
    if (!failing) return;
    const kind = failing.op === 'create' ? 'create' : 'other';
    const actuallySent = plan.requests
      .slice(0, error.subRequestIndex)
      .filter(
        r => r.collection === failing.collection && (r.op === 'create') === (kind === 'create')
      ).length;
    this.rateBudget.recordRateLimited(kind, failing.collection, actuallySent);
  }

  private async handleSendError(plan: BatchPlan, err: unknown): Promise<void> {
    const error = classifyError(err);
    this.lastError = error;
    this.addLog(`batch failed: ${error.kind}`);

    for (const cover of plan.covers) {
      await this.outbox.recordFailure(cover.seq, error);
    }

    switch (error.kind) {
      case 'network':
      case 'server': {
        this.sendAttempts++;
        this.setPhase(this.isOnlineFn() ? 'backoff' : 'offline');
        if (this.isOnlineFn()) this.scheduleBackoffRetry('transient');
        return;
      }
      case 'rateLimited': {
        this.sendAttempts++;
        this.setPhase('backoff');
        this.learnFromRateLimit(plan, error);
        this.scheduleBackoffRetry('rateLimited');
        return;
      }
      case 'auth': {
        const authEvent = await handleUnauthorized(this.pb);
        if (authEvent.type === 'refreshed') {
          this.setPhase('flushing');
          void this.attemptSend();
        } else {
          this.enterAuthRequired(error);
        }
        return;
      }
      case 'tagConflict': {
        const index = error.subRequestIndex;
        const request = index !== undefined ? plan.requests[index] : undefined;
        const result = request
          ? await resolveTagConflict(
              {
                pb: this.pb,
                outbox: this.outbox,
                rewriteOutboxTag: (a, b, winnerIsArea) =>
                  this.outbox.rewriteTag(a, b, winnerIsArea),
                sync: this.syncTarget
              },
              request.id
            )
          : null;
        if (result) {
          this.setPhase('flushing');
          void this.attemptSend();
        } else {
          await this.quarantineOne(plan, error);
        }
        return;
      }
      case 'alreadyExists': {
        const index = error.subRequestIndex;
        const request = index !== undefined ? plan.requests[index] : undefined;
        if (request) {
          await this.outbox.rewriteCreateAsUpdate(request.collection, request.id);
          this.setPhase('flushing');
          void this.attemptSend();
        } else {
          await this.quarantineOne(plan, error);
        }
        return;
      }
      case 'permanent': {
        // An opaque denial (nested 400/403/404, no unique-field violation) on this device's *own* record
        // is ambiguous: PocketBase's default auth-loading middleware doesn't hard-401 a stale/revoked
        // token on an ordinary collection route (`backend/CLAUDE.md`'s "loadAuthToken... does nothing in
        // case of... invalid or expired token" — it just proceeds unauthenticated), so a token another
        // device invalidated (a password change, §13) makes this device's own create/update/delete rule
        // deny it exactly the way a genuinely foreign record would — outer 400 for a create, 404 for an
        // update/delete, either way classified `permanent` with nothing to branch on. `authRefresh()`
        // *does* require a still-valid token (it 401s a stale one outright), so it's a reliable way to
        // tell the two apart before isolating/quarantining a unit that's actually just queued behind a
        // revoked session: on `authRequired`, leave it in the outbox and surface the sign-in prompt (§13's
        // "the outbox and cache are kept"); only a request that's still genuinely authenticated proceeds to
        // isolation as before.
        const authEvent = await handleUnauthorized(this.pb);
        if (authEvent.type === 'authRequired') {
          this.enterAuthRequired(error);
          return;
        }
        await this.isolateAndQuarantine(plan, error);
        return;
      }
      case 'config':
      case 'forbidden':
      default: {
        this.setPhase('paused');
        return;
      }
    }
  }

  /** §11 isolation: when more than one unit was in the failing batch, resend them one at a time to find
   * which one actually fails, quarantining only that one and resuming the rest. A single-unit batch skips
   * straight to quarantining it. */
  private async isolateAndQuarantine(plan: BatchPlan, fallbackError: SyncError): Promise<void> {
    const seqs = [...new Set(plan.covers.map(c => c.seq))];
    const units = seqs
      .map(seq => this.outbox.units().find(u => u.seq === seq))
      .filter((u): u is OutboxUnit => !!u);

    if (units.length <= 1) {
      const unit = units[0];
      if (unit) await this.quarantineUnit(unit, fallbackError);
      this.setPhase('flushing');
      void this.attemptSend();
      return;
    }

    const trySend = async (candidateUnits: OutboxUnit[]): Promise<'ok' | SyncError> => {
      const candidatePlan = planBatch(candidateUnits, {
        maxRequests: MAX_REQUESTS_PER_BATCH,
        createsRemaining: this.rateBudget.createsRemaining()
      });
      if (!candidatePlan || candidatePlan.requests.length === 0) return 'ok';
      try {
        const records = await sendBatch(this.pb, candidatePlan.requests);
        await this.outbox.confirm(candidatePlan.covers);
        let meta = this.meta;
        candidatePlan.requests.forEach((request, i) => {
          const record = records[i];
          if (!record) return;
          const applied = applyServerRecord(meta, this.outbox, request.collection, record);
          meta = applied.meta;
          toSyncCalls([applied.action], this.syncTarget);
        });
        this.meta = meta;
        await this.metaStore.save(meta);
        return 'ok';
      } catch (err) {
        return classifyError(err);
      }
    };

    const result = await isolate(units, trySend);
    if (result) {
      await this.quarantineUnit(result.failing, result.error);
    }
    this.setPhase('flushing');
    void this.attemptSend();
  }

  private async quarantineOne(plan: BatchPlan, error: SyncError): Promise<void> {
    const seqs = [...new Set(plan.covers.map(c => c.seq))];
    for (const seq of seqs) {
      const unit = this.outbox.units().find(u => u.seq === seq);
      if (unit) await this.quarantineUnit(unit, error);
    }
    this.setPhase('flushing');
    void this.attemptSend();
  }

  private async quarantineUnit(unit: OutboxUnit, error: SyncError): Promise<void> {
    const taken = await this.outbox.take(unit.seq);
    if (!taken) return;
    await this.quarantineStore.add(taken, error, this.now());
    this.quarantine = await this.quarantineStore.list();
    this.addLog(`quarantined unit seq=${unit.seq} (${error.kind})`);

    const ids = [...new Set(taken.changes.map(c => `${c.collection}/${c.id}`))].map(key => {
      const [collection, id] = key.split('/') as [Collection, string];
      return { collection, id };
    });
    await refetchIds(
      {
        pb: this.pb,
        sync: this.syncTarget,
        outbox: this.outbox,
        getMeta: () => this.meta,
        setMeta: async meta => {
          this.meta = meta;
          await this.metaStore.save(meta);
        }
      },
      ids
    );
    this.emit();
  }
}
