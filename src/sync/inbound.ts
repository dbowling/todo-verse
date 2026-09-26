// Realtime inbound (SYNC_DESIGN.md §9's "Realtime" note, §10.1's `PB_CONNECT` trigger): one
// `subscribe('*')` per collection, plus a `PB_CONNECT` listener that reports every connect (including the
// first) so `engine.ts` can trigger a resync. Events that arrive while a resync is running are buffered
// and replayed, in arrival order, once it finishes — the overlay's stale guard (§9) makes that order safe.
//
// `engine.ts` owns every record's fate: this module never calls `overlay.applyServerRecord` or a `sync.*`
// method itself, only the injected `applyRecord` callback, so there is exactly one place (the engine) that
// mutates `MetaState` and drives the store.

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
  /** Subscribes to every collection plus `PB_CONNECT`. Resolves once every subscription is registered. */
  start(): Promise<void>;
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

  async function start(): Promise<void> {
    const connectUnsub = await deps.pb.realtime.subscribe(
      'PB_CONNECT',
      (e: { clientId: string }) => {
        if (!stopped) deps.onConnect(e.clientId);
      }
    );
    if (stopped) {
      await connectUnsub();
    } else {
      unsubs.push(connectUnsub);
    }

    for (const collection of COLLECTIONS) {
      const unsub = await deps.pb
        .collection(collection)
        .subscribe('*', (e: { record: ServerRecord<Collection> }) => {
          handleEvent({ collection, record: e.record });
        });
      if (stopped) {
        await unsub();
      } else {
        unsubs.push(unsub);
      }
    }
  }

  async function stop(): Promise<void> {
    stopped = true;
    const toUnsub = unsubs.splice(0, unsubs.length);
    await Promise.all(toUnsub.map(unsub => unsub()));
  }

  return { start, stop, pauseForResync, resumeAfterResync };
}
