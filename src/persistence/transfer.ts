import type { ThingsData } from '../models/types';
import { applyMigrations, CURRENT_SCHEMA_VERSION } from './migrations';
import { deserializeThingsData } from './serialize';
import type { Snapshot } from './types';
import { isSnapshotShape } from './validate';

// The dev menu's "Export JSON" / "Import JSON" pair (see `DevMenu.tsx`). Pulled out as plain functions
// (no DOM/File APIs) so the parse path is unit-testable directly.

/** Builds the exact JSON string "Export JSON" downloads: the same `Snapshot` shape `localStorageStore`
 * writes, so an exported file can always be re-imported (here or after a fresh `mise run reset`). */
export function buildSnapshotJson(data: ThingsData): string {
  const snapshot: Snapshot = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    data
  };
  return JSON.stringify(snapshot, null, 2);
}

/** Parses, validates, and migrates an imported snapshot file's text. Throws a descriptive `Error` on any
 * problem (invalid JSON, unrecognized shape, newer `schemaVersion` than this build) — the caller (the
 * dev menu) is responsible for catching it and telling the user, same as `load.ts` does for the
 * automatic startup load. */
export function parseSnapshotJson(text: string): ThingsData {
  const parsed: unknown = JSON.parse(text);

  if (!isSnapshotShape(parsed)) {
    throw new Error('Not a recognized Toverse snapshot file.');
  }
  if (parsed.schemaVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `This snapshot is schemaVersion ${parsed.schemaVersion}, newer than this build (${CURRENT_SCHEMA_VERSION}).`
    );
  }

  const migrated = applyMigrations(parsed.data, parsed.schemaVersion);
  return deserializeThingsData(migrated);
}
