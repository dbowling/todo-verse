// Tauri-backed `KeyValueStore` (A5, SYNC_DESIGN.md §15): wraps `@tauri-apps/plugin-store`'s `Store` in one
// file (`sync.json`) under the app data dir, shared by every signed-in user's namespaced keys (`syncKey`)
// the same way `IndexedDbStore`'s single database is. Opened with `autoSave: false` so this layer decides
// exactly when a write becomes durable: `set`/`delete` await `store.save()` before resolving, matching
// `IndexedDbStore`'s "resolves once durable" contract (SYNC_DESIGN §4 rule 3 / §15).
//
// Every value round-trips through the plugin's own IPC serialization (JSON under the hood), the same way
// `IndexedDbStore`'s structured clone and `MemoryStore`'s `structuredClone` do — so a caller can't mutate
// the stored value by holding a reference to what it passed in or got back (see `storeContract.ts`'s
// aliasing tests). Sync code only ever stores JSON-safe values (`OutboxUnit`, `MetaState`, the cache's
// `Snapshot`, etc. are all plain JSON already, dates as ISO strings via `src/persistence/serialize.ts`).

import { Store } from '@tauri-apps/plugin-store';
import type { KeyValueStore } from './types';

/** The store's file name inside the app data dir (`~/Library/Application Support/com.danbowling.toverse/`
 * on macOS — see `src-tauri/CLAUDE.md`). One file for every user's sync state, namespaced by `syncKey`. */
export const SYNC_STORE_FILE = 'sync.json';

export class TauriStore implements KeyValueStore {
  private storePromise: Promise<Store> | null = null;

  constructor(private readonly path: string = SYNC_STORE_FILE) {}

  /** Lazily opens (or creates) the store file, caching the in-flight promise — mirrors
   * `IndexedDbStore.open()`'s lazy-open-once pattern so the constructor stays synchronous. */
  private open(): Promise<Store> {
    if (!this.storePromise) {
      this.storePromise = Store.load(this.path, { autoSave: false });
    }
    return this.storePromise;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const store = await this.open();
    return store.get<T>(key);
  }

  async set<T>(key: string, value: T): Promise<void> {
    const store = await this.open();
    await store.set(key, value);
    await store.save();
  }

  async delete(key: string): Promise<void> {
    const store = await this.open();
    await store.delete(key);
    await store.save();
  }

  async keys(prefix: string): Promise<string[]> {
    const store = await this.open();
    const all = await store.keys();
    return all.filter(key => key.startsWith(prefix)).sort();
  }
}
