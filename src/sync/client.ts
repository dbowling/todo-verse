// The PocketBase SDK instance (SYNC_DESIGN.md §15). Deliberately tiny: construction only, no auth flow
// (that's `auth.ts`) and no batch/error handling (that's `batch.ts`).

import PocketBase from 'pocketbase';
import type { BaseAuthStore } from 'pocketbase';

export interface CreateClientOptions {
  /** Defaults to `import.meta.env.VITE_PB_URL` (`.env.development` / `.env.example`). */
  baseUrl?: string;
  /** Injectable so a later Tauri build (A5) can swap in a store backed by its own secure storage instead
   * of the SDK's default `LocalAuthStore` (browser `localStorage`) — see SYNC_DESIGN.md §15's
   * `KeyValueStore` note and the `client.ts` module doc. `undefined` keeps the SDK's default. */
  authStore?: BaseAuthStore;
}

/**
 * Creates a PocketBase client configured the way SYNC_DESIGN.md §3 ("Platform") requires: auto-cancellation
 * off, since the SDK cancels duplicate in-flight requests by default and this layer relies on being able
 * to have more than one request in flight (a resync alongside a flush, for instance).
 */
export function createClient(options: CreateClientOptions = {}): PocketBase {
  const baseUrl = options.baseUrl ?? import.meta.env.VITE_PB_URL;
  const pb = new PocketBase(baseUrl, options.authStore);
  pb.autoCancellation(false);
  return pb;
}
