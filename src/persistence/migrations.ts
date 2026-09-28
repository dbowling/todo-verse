// Client schema migrations for browser snapshots. Bump `CURRENT_SCHEMA_VERSION` and add a step whenever
// a data-model change needs to upgrade an older saved snapshot — see CLAUDE.md ("Data-model changes").
// Steps run oldest-first against the *raw* `data` payload (plain JSON, before `serialize.ts` revives
// `Date`s), so a step never needs to think about `Date` instances, only plain values.
//
// History:
//   v1  the first saved shape.
//   v2  E4: tasks and projects gain `importance`.

export const CURRENT_SCHEMA_VERSION = 2;

export interface MigrationStep {
  /** The schema version this step upgrades *to*. A step only runs against a snapshot whose stored
   * version is below it. */
  version: number;
  migrate(rawData: unknown): unknown;
}

interface RawItems {
  tasks?: unknown;
  projects?: unknown;
  [key: string]: unknown;
}

/** v2 (E4, VIEWS_SPEC.md §2.2): every saved task and project gets `importance: null` — **undecided on
 * purpose** (VIEWS_SPEC EM3), so everything an existing user has lands in the matrix's Unsorted tray. An
 * `importance` that is somehow already present is left alone. */
function addImportance(rawData: unknown): unknown {
  const data = rawData as RawItems;
  const withImportance = (items: unknown): unknown =>
    Array.isArray(items)
      ? items.map(item =>
          item !== null && typeof item === 'object' && !('importance' in item)
            ? { ...item, importance: null }
            : item
        )
      : items;
  return { ...data, tasks: withImportance(data.tasks), projects: withImportance(data.projects) };
}

export const MIGRATIONS: MigrationStep[] = [{ version: 2, migrate: addImportance }];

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
