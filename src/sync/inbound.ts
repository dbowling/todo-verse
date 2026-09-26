// Realtime inbound (SYNC_DESIGN.md §9's "Realtime" note, §10.1's `PB_CONNECT` trigger): one
// `subscribe('*')` per collection, plus a `PB_CONNECT` listener that reports every connect (including the
// first) so `engine.ts` can trigger a resync. Events that arrive while a resync is running are buffered
// and replayed, in arrival order, once it finishes — the overlay's stale guard (§9) makes that order safe.
//
// `engine.ts` owns every record's fate: this module never calls `overlay.applyServerRecord` or a `sync.*`
// method itself, only the injected `applyRecord` callback, so there is exactly one place (the engine) that
// mutates `MetaState` and drives the store.
//
// `start()` never rejects. The PocketBase JS SDK's `RealtimeService.connectErrorHandler` only schedules a
// reconnect once it's had at least one successful connect (`!this.clientId && !this.reconnectAttempts`
// short-circuits straight to giving up); a connect failure on the very first attempt — exactly what a cold
// start against an unreachable server produces — rejects every pending `subscribe()` call and never retries
// on its own (`SYNC_DESIGN.md` §3's Realtime note, `src/sync/CLAUDE.md`'s PocketBase-behaviors list). So a
// failed `start()` resolves `false` instead of throwing, after unsubscribing anything that *did* register
// and clearing the SDK's own `RealtimeService` state (`pb.realtime.unsubscribe()` with no topic) — a
// rejected `subscribe()` still leaves its listener sitting in the SDK's internal `subscriptions` map (it's
// pushed there before `connect()` is awaited), so without this cleanup a later retry that succeeds would
// end up with that stale listener *and* the new one both firing per event. `engine.ts` is the one that
// decides what a `false` result means (go `offline`, retry with backoff) — this module only ever reports
// success/failure of one attempt.

import type PocketBase from 'pocketbase';
import type { Collection, ServerRecord } from './types';

const COLLECTIONS: Collection[] = ['tasks', 'projects', 'tags'];

interface RawEvent {
  collection: Collection;
  record: ServerRecord<Collection>;
}

export interface InboundDeps {
  pb: PocketBase;
  /** Applies one server record through the overlay and the store — always `engine.ts`'s
   * `applyServerRecord` + `toSyncCalls`, injected so this module never reaches into the overlay itself. */
  applyRecord(collection: Collection, record: ServerRecord<Collection>): void;
  /** Fires on every `PB_CONNECT`, including the first (§10.1: "events aren't replayed", so every connect
   * is treated as routine). */
  onConnect(clientId: string): void;
}

export interface InboundController {
  /** Subscribes to every collection plus `PB_CONNECT`. Resolves `true` once every subscription is
   * registered, or `false` if any of them failed — never rejects (see the module comment above). A
   * `false` result has already cleaned up after itself; calling `start()` again is a plain retry. */
  start(): Promise<boolean>;
  /** Unsubscribes everything. Safe to call more than once, and before `start()` resolves. */
  stop(): Promise<void>;
  /** Buffer subsequent events instead of applying them immediately (a resync is about to run). */
  pauseForResync(): void;
  /** Replays buffered events, oldest first, then resumes immediate application. */
  resumeAfterResync(): void;
}

export function createInbound(deps: InboundDeps): InboundController {
  let paused = false;
  let stopped = false;
  const buffer: RawEvent[] = [];
  // Kept as the SDK's own `() => Promise<void>` (never fire-and-forget-wrapped): `stop()` awaits every one
  // of these before resolving, so a subsequent `start()` never races an unsubscribe still in flight — the
  // SDK only closes/frees the underlying SSE connection once its unsubscribe round-trip completes.
  const unsubs: Array<() => Promise<void>> = [];

  function applyOne(event: RawEvent): void {
    if (stopped) return;
    deps.applyRecord(event.collection, event.record);
  }

  function handleEvent(event: RawEvent): void {
    if (paused) {
      buffer.push(event);
      return;
    }
    applyOne(event);
  }

  function pauseForResync(): void {
    paused = true;
  }

  function resumeAfterResync(): void {
    paused = false;
    const events = buffer.splice(0, buffer.length);
    for (const event of events) {
      applyOne(event);
    }
  }

  async function subscribeAll(): Promise<void> {
    const connectUnsub = await deps.pb.realtime.subscribe(
      'PB_CONNECT',
      (e: { clientId: string }) => {
        if (!stopped) deps.onConnect(e.clientId);
      }
    );
    unsubs.push(connectUnsub);

    for (const collection of COLLECTIONS) {
      const unsub = await deps.pb
        .collection(collection)
        .subscribe('*', (e: { record: ServerRecord<Collection> }) => {
          handleEvent({ collection, record: e.record });
        });
      unsubs.push(unsub);
    }
  }

  /** Unsubscribes anything from a failed attempt that *did* register, then clears the SDK's own realtime
   * state outright — see the module comment: a rejected `subscribe()` can leave a listener behind that our
   * own `unsubs` never learned about. Safe even though this is normally the sole owner of `pb.realtime`:
   * nothing else in this codebase subscribes to it. */
  async function cleanupFailedStart(): Promise<void> {
    const toUnsub = unsubs.splice(0, unsubs.length);
    await Promise.all(toUnsub.map(unsub => unsub().catch(() => {})));
    await deps.pb.realtime.unsubscribe().catch(() => {});
  }

  async function start(): Promise<boolean> {
    try {
      await subscribeAll();
    } catch {
      await cleanupFailedStart();
      return false;
    }
    if (stopped) {
      await stop();
      return false;
    }
    return true;
  }

  async function stop(): Promise<void> {
    stopped = true;
    const toUnsub = unsubs.splice(0, unsubs.length);
    await Promise.all(toUnsub.map(unsub => unsub()));
  }

  return { start, stop, pauseForResync, resumeAfterResync };
}
