// Client schema migrations for browser snapshots. Bump `CURRENT_SCHEMA_VERSION` and add a step whenever
// a data-model change needs to upgrade an older saved snapshot — see CLAUDE.md ("Data-model changes").
// Steps run oldest-first against the *raw* `data` payload (plain JSON, before `serialize.ts` revives
// `Date`s), so a step never needs to think about `Date` instances, only plain values.
//
// Example for a hypothetical v2 that adds a `Project.color` field:
//
//   export const CURRENT_SCHEMA_VERSION = 2;
//   export const MIGRATIONS: MigrationStep[] = [
//     { version: 2, migrate: raw => addDefaultProjectColor(raw as RawThingsDataV1) }
//   ];

export const CURRENT_SCHEMA_VERSION = 1;

export interface MigrationStep {
  /** The schema version this step upgrades *to*. A step only runs against a snapshot whose stored
   * version is below it. */
  version: number;
  migrate(rawData: unknown): unknown;
}

// No migrations needed yet — schema version 1 is the only version that has ever been written.
export const MIGRATIONS: MigrationStep[] = [];

/** Applies every step above `fromVersion`, in ascending order. `steps` defaults to `MIGRATIONS` but can
 * be overridden (tests inject a fake list to exercise the mechanism without waiting for a real v2). */
export function applyMigrations(
  rawData: unknown,
  fromVersion: number,
  steps: MigrationStep[] = MIGRATIONS
): unknown {
  return [...steps]
    .sort((a, b) => a.version - b.version)
    .filter(step => step.version > fromVersion)
    .reduce((data, step) => step.migrate(data), rawData);
}
