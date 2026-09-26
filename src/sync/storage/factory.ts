// Storage/auth-store selection (A5, SYNC_DESIGN.md §15): picks the Tauri-backed `KeyValueStore` (and its
// matching PocketBase auth store, `tauriAuthStore.ts`) when running inside the native shell, or the
// existing browser `IndexedDbStore` + the SDK's default `LocalAuthStore` otherwise (§13's "`LocalAuthStore`
// in the browser; A5 swaps in a Tauri-backed `AsyncAuthStore`"). `isTauri()` (`@tauri-apps/api/core`) is a
// cheap synchronous capability check that's safe to call from a plain browser tab — it just returns
// `false` there, same as every other Tauri API. Kept as one small module so `SyncedApp` doesn't need to
// know which platform it's on beyond calling this once at startup.

import { isTauri } from '@tauri-apps/api/core';
import type { BaseAuthStore } from 'pocketbase';
import { createTauriAuthStore } from '../tauriAuthStore';
import { IndexedDbStore } from './indexedDb';
import { TauriStore } from './tauriStore';
import type { KeyValueStore } from './types';

export interface Storage {
  store: KeyValueStore;
  /** `undefined` keeps `createClient`'s default (the SDK's `LocalAuthStore`) — the browser fallback. */
  authStore: BaseAuthStore | undefined;
}

/**
 * Resolves the storage seam once at startup. Async because the Tauri path's auth store needs its
 * previously-saved token loaded (§13) before `SyncedApp` constructs the PocketBase client and reads
 * `authStore.record?.id` — see `tauriAuthStore.ts`'s doc comment for why that's synchronous-by-the-time-
 * this-resolves rather than raced against `AsyncAuthStore`'s own internal queue.
 */
export async function createStorage(): Promise<Storage> {
  if (isTauri()) {
    const store = new TauriStore();
    const authStore = await createTauriAuthStore(store);
    return { store, authStore };
  }
  return { store: new IndexedDbStore(), authStore: undefined };
}
