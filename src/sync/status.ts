// React bindings for the engine (SYNC_DESIGN.md §14, §14.1): `SyncContext` carries the running
// `SyncEngine` (or `null` in local mode / Storybook, where there is no engine at all — see §5's mode
// table), and every hook here degrades gracefully to "nothing to show" / "do nothing" without one, so
// components that read sync status never need to branch on which root rendered them.

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import type { SyncEngine, SyncSnapshot, SyncStatus } from './engine';
import type { Collection, QuarantineEntry, RecentlyDeletedEntry } from './types';

export const SyncContext = createContext<SyncEngine | null>(null);

const EMPTY_ISSUES: QuarantineEntry[] = [];

/** The engine's full snapshot (§14's `SyncStatus` plus the outbox/quarantine/recovery/log), or `null`
 * outside a `SyncContext` (local mode, Storybook). `SyncEngine.getSnapshot()` returns the same object
 * identity until something actually changes, so this never causes a re-render on its own. */
export function useSyncSnapshot(): SyncSnapshot | null {
  const engine = useContext(SyncContext);
  const subscribe = useCallback(
    (onStoreChange: () => void) => (engine ? engine.subscribe(onStoreChange) : () => {}),
    [engine]
  );
  const getSnapshot = useCallback(() => engine?.getSnapshot() ?? null, [engine]);
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** Just the `SyncStatus` half of the snapshot (§14) — what the sync panel's Status section and any
 * "syncing…" indicator need. `null` outside a `SyncContext`. */
export function useSyncStatus(): SyncStatus | null {
  return useSyncSnapshot()?.status ?? null;
}

/** §14.1: every quarantined unit touching `collection/id` — a task or project row's caution icon reads
 * this. Always `[]` (a stable empty array, so it never trips a memoized row's equality check) outside a
 * `SyncContext`, or when nothing quarantined touches this record. */
export function useRecordSyncIssues(collection: Collection, id: string): QuarantineEntry[] {
  const snapshot = useSyncSnapshot();
  return useMemo(() => {
    if (!snapshot || snapshot.quarantine.length === 0) return EMPTY_ISSUES;
    const matches = snapshot.quarantine.filter(entry =>
      entry.unit.changes.some(change => change.collection === collection && change.id === id)
    );
    return matches.length > 0 ? matches : EMPTY_ISSUES;
  }, [snapshot, collection, id]);
}

export interface SyncActions {
  retryQuarantined(seq: number): void;
  discardQuarantined(seq: number): void;
  resyncNow(): void;
  retryNow(): void;
  /** B7.2 (§10.3): drops a recovery slot. */
  discardRecoverySlot(id: string): void;
  /** B7.2: dismisses the one-time rollback banner for one slot, persisted per slot. */
  dismissRecoveryBanner(id: string): void;
  /** B7.3 (§6.1/D14): tombstones from the last 24 h, fetched live from the server. Resolves `[]` outside a
   * `SyncContext`. */
  listRecentlyDeleted(): Promise<RecentlyDeletedEntry[]>;
  /** B7.3: undoes one recent delete — a local write through the outbox that clears the tombstone field,
   * including §6.1's cascading rules. Resolves once the write is durably queued; a rejection (e.g. a
   * reused tag name) shows up later as a quarantine entry, not as a thrown error here. */
  undoDelete(collection: Collection, id: string): Promise<void>;
  /** B6 / D8: "Log out" — clears only the token; the cache and outbox are kept. */
  logout(): Promise<void>;
  /** B6 / D8: "Log out and erase" — deletes this user's whole sync namespace. Callers (the dev menu) must
   * warn first and offer an export when the outbox/quarantine isn't empty; this always erases once called. */
  logoutAndErase(): Promise<void>;
}

const NOOP_ACTIONS: SyncActions = {
  retryQuarantined: () => {},
  discardQuarantined: () => {},
  resyncNow: () => {},
  retryNow: () => {},
  discardRecoverySlot: () => {},
  dismissRecoveryBanner: () => {},
  listRecentlyDeleted: async () => [],
  undoDelete: async () => {},
  logout: async () => {},
  logoutAndErase: async () => {}
};

/** The sync panel's / the per-record dialog's actions (§14, §14.1), no-ops outside a `SyncContext` so a
 * caller never needs to check `useContext(SyncContext)` itself first. */
export function useSyncActions(): SyncActions {
  const engine = useContext(SyncContext);
  return useMemo(() => {
    if (!engine) return NOOP_ACTIONS;
    return {
      retryQuarantined: seq => void engine.retryQuarantined(seq),
      discardQuarantined: seq => void engine.discardQuarantined(seq),
      resyncNow: () => engine.resyncNow(),
      retryNow: () => engine.retryNow(),
      discardRecoverySlot: id => void engine.discardRecoverySlot(id),
      dismissRecoveryBanner: id => void engine.dismissRecoveryBanner(id),
      listRecentlyDeleted: () => engine.listRecentlyDeleted(new Date()),
      undoDelete: (collection, id) => engine.undoDelete(collection, id),
      logout: () => engine.logout(),
      logoutAndErase: () => engine.logoutAndErase()
    };
  }, [engine]);
}
