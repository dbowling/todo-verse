import type { Snapshot, SnapshotStore } from './types';

const SNAPSHOT_KEY = 'toverse.snapshot';
const CORRUPT_KEY = 'toverse.snapshot.corrupt';

/** `SnapshotStore` backed by `localStorage`. `storage` is injectable (defaults to `window.localStorage`)
 * so tests can pass an in-memory fake instead — the unit test project runs in a Node environment with no
 * `window`, so the default must only be evaluated when the function is actually called without an
 * argument, never at module load time. */
export function createLocalStorageStore(storage: Storage = window.localStorage): SnapshotStore {
  return {
    load() {
      const raw = storage.getItem(SNAPSHOT_KEY);
      if (raw === null) return null;
      try {
        return JSON.parse(raw);
      } catch (err) {
        console.warn('[persistence] stored snapshot is not valid JSON; backing it up', err);
        try {
          storage.setItem(CORRUPT_KEY, raw);
        } catch {
          // best-effort — storage may be full or unavailable; nothing more we can do
        }
        return null;
      }
    },

    save(snapshot: Snapshot) {
      try {
        storage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
      } catch (err) {
        console.warn('[persistence] failed to save snapshot', err);
      }
    },

    clear() {
      storage.removeItem(SNAPSHOT_KEY);
    },

    backupCorrupt(raw: unknown) {
      try {
        storage.setItem(CORRUPT_KEY, JSON.stringify(raw));
      } catch (err) {
        console.warn('[persistence] failed to back up corrupt snapshot', err);
      }
    }
  };
}
