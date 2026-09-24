import type { ThingsData } from '../models/types';

// Browser persistence (roadmap W1): a local-only stand-in for real PocketBase sync that plugs into the
// same seams a backend adapter will eventually use (`onLocalChange` out, `initialData`/`syncRef.replaceAll`
// in — see DATA_MODEL.md §6). See CLAUDE.md ("Data-model changes") for the rule that keeps this in sync
// with the PocketBase schema.

/** What gets written to storage. `data` always carries real `Date` objects (the same shape `ThingsData`
 * uses everywhere else) — `JSON.stringify` turns a `Date` into an ISO string for free on the way out, but
 * `JSON.parse` does *not* turn it back into a `Date` on the way in, so the read path needs the explicit,
 * field-by-field revival in `serialize.ts`. */
export interface Snapshot {
  schemaVersion: number;
  savedAt: string;
  data: ThingsData;
}

/** A small, synchronous storage seam. Deliberately minimal so an IndexedDB store or a Tauri store
 * (roadmap A5) can implement the same interface later — `load`/`save`/`clear` map directly onto any
 * key-value store, and `backupCorrupt` is just "write this somewhere else instead". */
export interface SnapshotStore {
  /** The last saved value, or `null` if nothing is stored yet (or the stored value isn't valid JSON —
   * that case backs itself up via `backupCorrupt` before returning `null`). Returned as `unknown`,
   * *not* validated or migrated yet: `load.ts` does that before trusting it as a `Snapshot`. */
  load(): unknown | null;
  save(snapshot: Snapshot): void;
  clear(): void;
  /** A stored value that `load()` returned but that later failed shape validation, was a newer
   * `schemaVersion` than this build, or failed to migrate — so it isn't silently lost or overwritten.
   * Implementations should keep it under a separate key/slot from `load`/`save`. */
  backupCorrupt(raw: unknown): void;
}
