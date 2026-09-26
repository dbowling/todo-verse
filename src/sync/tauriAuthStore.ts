// Tauri-backed PocketBase auth store (A5, SYNC_DESIGN.md §13, §15): a PocketBase `AsyncAuthStore` whose
// save/clear persist through the same Tauri `KeyValueStore` the sync engine uses (`storage/tauriStore.ts`),
// under one non-namespaced key — the token isn't per-user data the way `syncKey`'s `cache`/`outbox`/etc.
// are (SYNC_DESIGN §7); it's "whoever is currently signed in on this device", which is exactly what
// `BaseAuthStore` already models. This is the browser `LocalAuthStore`'s counterpart: `client.ts`'s
// `CreateClientOptions.authStore` accepts either.

import { AsyncAuthStore } from 'pocketbase';
import type { AuthRecord } from 'pocketbase';
import type { KeyValueStore } from './storage/types';

/** Not namespaced per user (unlike `syncKey`'s sync-state keys) — there is exactly one active session per
 * device at a time, tracked the same way the browser's `LocalAuthStore` tracks it in one `localStorage`
 * key. */
export const AUTH_STORE_KEY = 'toverse.auth';

interface StoredAuth {
  token?: string;
  record?: AuthRecord;
}

/**
 * Builds an `AsyncAuthStore` backed by `store`, with the previously-saved token/record (if any) already
 * loaded into it synchronously before this resolves — so the token survives quitting the app (A5's
 * done-when) without racing `AsyncAuthStore`'s own internal async queue: rather than pass the saved value
 * as `initial` (which `AsyncAuthStore` loads on its own queue, asynchronously, after construction), this
 * reads it first and calls `save()` directly, which is synchronous on `BaseAuthStore`'s side (only the
 * persistence write-back is async) — so by the time this function's promise resolves, `authStore.token`/
 * `.record` already reflect it, and the caller can safely construct the PocketBase client and read
 * `authStore.record?.id` immediately (`SyncedApp`'s `boot()`).
 */
export async function createTauriAuthStore(store: KeyValueStore): Promise<AsyncAuthStore> {
  const serialized = await store.get<string>(AUTH_STORE_KEY);

  const authStore = new AsyncAuthStore({
    save: async serializedPayload => {
      await store.set(AUTH_STORE_KEY, serializedPayload);
    },
    clear: async () => {
      await store.delete(AUTH_STORE_KEY);
    }
  });

  if (serialized) {
    try {
      const parsed = JSON.parse(serialized) as StoredAuth;
      authStore.save(parsed.token ?? '', parsed.record ?? null);
    } catch {
      // Corrupt/unparseable value: leave the store empty, same as a missing one — matches
      // `AsyncAuthStore`'s own `_loadInitial` swallowing a parse failure the same way.
    }
  }

  return authStore;
}
