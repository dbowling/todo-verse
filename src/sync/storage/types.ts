// The storage seam sync persists through (SYNC_DESIGN.md §15). `memory.ts` implements this for tests,
// `indexedDb.ts` for the browser; a future Tauri store (A5) implements the same interface. Every value
// this layer writes is namespaced per user (`syncKey`) so switching users never mixes data (D8), and
// `LAST_USER_KEY` remembers who was last signed in so the app can open offline.

/** A small async key-value store. `set`/`delete` resolve once the write is durable — callers that must
 * write-before-send (the outbox, SYNC_DESIGN §4 rule 3) rely on that. */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every key currently stored whose name starts with `prefix`, sorted ascending. */
  keys(prefix: string): Promise<string[]>;
}

/** The things a signed-in user's sync state is split across (SYNC_DESIGN §7). `flags` is F4
 * (FEATURE_FLAGS.md §3): the cached `feature_flags`/`user_feature_flags` merge, namespaced the same way as
 * everything else so `SyncEngine.logoutAndErase()`'s prefix delete removes it along with the rest. */
export type SyncStorageKey = 'cache' | 'outbox' | 'meta' | 'quarantine' | 'recovery' | 'flags';

/** Namespaces a per-user sync key: `toverse.sync.v1.<userId>.<key>`. */
export function syncKey(userId: string, key: SyncStorageKey): string {
  return `toverse.sync.v1.${userId}.${key}`;
}

/** Remembers the last signed-in user id, so the app can open offline before auth has a chance to run. */
export const LAST_USER_KEY = 'toverse.sync.lastUser';
