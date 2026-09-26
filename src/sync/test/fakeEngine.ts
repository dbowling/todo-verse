// A `SyncEngine` stand-in for stories and any test that just needs a `SyncContext` value to read from
// (SYNC_DESIGN.md §14.1, §16 step 7) — never a real engine (no PocketBase client, no timers, no network).
// Exposes exactly the surface `src/sync/status.ts`'s hooks use: `subscribe`/`getSnapshot` and the four
// `SyncActions` methods. Callers observe which action fired (and with what `seq`) via the `on*` callbacks
// rather than by re-reading engine state, since this fake never actually mutates its snapshot.

import type { SyncEngine, SyncLogEntry, SyncSnapshot, SyncStatus } from '../engine';
import type { OutboxUnit, QuarantineEntry, RecentlyDeletedEntry, RecoverySlot } from '../types';

const DEFAULT_STATUS: SyncStatus = {
  phase: 'idle',
  pending: 0,
  quarantined: 0,
  recoveries: 0,
  lastSyncedAt: null,
  nextRetryAt: null,
  lastError: null
};

export interface FakeSyncEngineOptions {
  status?: Partial<SyncStatus>;
  outbox?: OutboxUnit[];
  inFlightSeqs?: number[];
  quarantine?: QuarantineEntry[];
  recovery?: RecoverySlot[];
  log?: SyncLogEntry[];
  onRetryQuarantined?(seq: number): void;
  onDiscardQuarantined?(seq: number): void;
  onResyncNow?(): void;
  onRetryNow?(): void;
  onDiscardRecoverySlot?(id: string): void;
  onDismissRecoveryBanner?(id: string): void;
  /** B7.3: a fixed list to resolve for `listRecentlyDeleted()`. */
  recentlyDeleted?: RecentlyDeletedEntry[];
  onUndoDelete?(collection: string, id: string): void;
  /** When set, `undoDelete` rejects with this message instead of resolving — a story for the (rare, e.g.
   * a local storage write failure) case where the write can't even be queued, distinct from a queued undo
   * the *server* later rejects (which shows up as an ordinary quarantine entry, not a thrown error). */
  undoDeleteError?: string;
  /** When true, `undoDelete` never resolves — a story showing the "Undoing…" state deterministically,
   * without racing a promise that resolves on its own. */
  undoDeleteNeverResolves?: boolean;
  /** B6: observes `logout()`/`logoutAndErase()` calls, the same "assert the callback fired" pattern as the
   * other actions here — this fake never actually changes phase or storage. */
  onLogout?(): void;
  onLogoutAndErase?(): void;
}

/** Builds a fixed snapshot from `options` (nothing here reacts to the engine's own actions — a story
 * that wants to show the *result* of clicking Retry/Discard should assert the callback fired, not expect
 * the fake's data to change) and returns it cast as `SyncEngine` so it can be dropped straight into
 * `SyncContext.Provider`. */
export function createFakeSyncEngine(options: FakeSyncEngineOptions = {}): SyncEngine {
  const outbox = options.outbox ?? [];
  const quarantine = options.quarantine ?? [];

  const snapshot: SyncSnapshot = {
    status: {
      ...DEFAULT_STATUS,
      pending: outbox.length,
      quarantined: quarantine.length,
      recoveries: options.recovery?.length ?? 0,
      ...options.status
    },
    outbox,
    inFlightSeqs: options.inFlightSeqs ?? [],
    quarantine,
    recovery: options.recovery ?? [],
    log: options.log ?? []
  };

  const fakeEngine = {
    subscribe: (_listener: () => void) => () => {},
    getSnapshot: () => snapshot,
    retryQuarantined: (seq: number) => options.onRetryQuarantined?.(seq),
    discardQuarantined: (seq: number) => options.onDiscardQuarantined?.(seq),
    resyncNow: () => options.onResyncNow?.(),
    retryNow: () => options.onRetryNow?.(),
    discardRecoverySlot: (id: string) => options.onDiscardRecoverySlot?.(id),
    dismissRecoveryBanner: (id: string) => options.onDismissRecoveryBanner?.(id),
    listRecentlyDeleted: async () => options.recentlyDeleted ?? [],
    undoDelete: async (collection: string, id: string) => {
      options.onUndoDelete?.(collection, id);
      if (options.undoDeleteNeverResolves) return new Promise<void>(() => {});
      if (options.undoDeleteError) throw new Error(options.undoDeleteError);
    },
    logout: async () => options.onLogout?.(),
    logoutAndErase: async () => options.onLogoutAndErase?.()
  };

  return fakeEngine as unknown as SyncEngine;
}
