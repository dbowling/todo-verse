import type { ThingsData } from '../models/types';
import {
  applyMigrations,
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  type MigrationStep
} from './migrations';
import { deserializeThingsData } from './serialize';
import type { SnapshotStore } from './types';
import { isSnapshotShape } from './validate';

/** Loads the initial `ThingsData` for `<ThingsProvider initialData>`: reads `store`, validates and
 * migrates it, and falls back to `fallback` (sample data in practice) whenever the stored value is
 * missing, unreadable, a newer `schemaVersion` than this build understands, or fails to migrate. Never
 * throws — every failure path logs a `console.warn`, backs the unreadable value up via
 * `store.backupCorrupt`, and returns `fallback` so a bad snapshot can't crash the app or get silently
 * overwritten by a fresh one on the next save.
 *
 * `steps` defaults to the real `MIGRATIONS` list but can be overridden, so a test can inject a fake step
 * (including one that throws) without waiting for a real schema bump. */
export function loadInitialData(
  store: SnapshotStore,
  fallback: ThingsData,
  steps: MigrationStep[] = MIGRATIONS
): ThingsData {
  let raw: unknown;
  try {
    raw = store.load();
  } catch (err) {
    console.warn('[persistence] failed to read snapshot store; using sample data', err);
    return fallback;
  }

  if (raw === null || raw === undefined) {
    return fallback;
  }

  if (!isSnapshotShape(raw)) {
    console.warn(
      '[persistence] stored snapshot has an unrecognized shape; falling back to sample data'
    );
    store.backupCorrupt(raw);
    return fallback;
  }

  if (raw.schemaVersion > CURRENT_SCHEMA_VERSION) {
    console.warn(
      `[persistence] stored snapshot is schemaVersion ${raw.schemaVersion}, newer than this build ` +
        `(${CURRENT_SCHEMA_VERSION}); falling back to sample data`
    );
    store.backupCorrupt(raw);
    return fallback;
  }

  try {
    const migrated = applyMigrations(raw.data, raw.schemaVersion, steps);
    return deserializeThingsData(migrated);
  } catch (err) {
    console.warn(
      '[persistence] failed to migrate stored snapshot; falling back to sample data',
      err
    );
    store.backupCorrupt(raw);
    return fallback;
  }
}
