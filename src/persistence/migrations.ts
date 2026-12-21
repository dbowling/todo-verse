// Client schema migrations for browser snapshots. Bump `CURRENT_SCHEMA_VERSION` and add a step whenever
// a data-model change needs to upgrade an older saved snapshot — see CLAUDE.md ("Data-model changes").
// Steps run oldest-first against the *raw* `data` payload (plain JSON, before `serialize.ts` revives
// `Date`s), so a step never needs to think about `Date` instances, only plain values.
//
// History:
//   v1  the first saved shape.
//   v2  E4: tasks and projects gain `importance`.
//   v3  P2: `data` gains `settings` (every preference unset).
//   v4  AF1: tags gain `isArea`/`areaOrder` (not an area), projects gain `areaOrder` (`{}`).

export const CURRENT_SCHEMA_VERSION = 4;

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

/** v3 (P2, PREFERENCES.md §4): `data` gains `settings` with every preference `null` (unset, so the
 * defaults apply). A `settings` that is somehow already present is left alone. */
function addSettings(rawData: unknown): unknown {
  const data = rawData as RawItems;
  if ('settings' in data) return data;
  return { ...data, settings: { weekStartsOn: null, urgencyWindow: null } };
}

/** v4 (AF1, AREAS_AND_OKRS.md §3.6): every saved tag becomes "not an area" (`isArea: false`,
 * `areaOrder: null`) and every saved project gets an empty `areaOrder` map. A field that is somehow
 * already present is left alone. */
function addAreas(rawData: unknown): unknown {
  const data = rawData as RawItems & { tags?: unknown };
  const mapAll = (items: unknown, defaults: Record<string, unknown>): unknown =>
    Array.isArray(items)
      ? items.map(item => {
          if (item === null || typeof item !== 'object') return item;
          const missing = Object.fromEntries(
            Object.entries(defaults).filter(([key]) => !(key in item))
          );
          return Object.keys(missing).length > 0 ? { ...item, ...missing } : item;
        })
      : items;
  return {
    ...data,
    tags: mapAll(data.tags, { isArea: false, areaOrder: null }),
    projects: mapAll(data.projects, { areaOrder: {} })
  };
}

export const MIGRATIONS: MigrationStep[] = [
  { version: 2, migrate: addImportance },
  { version: 3, migrate: addSettings },
  { version: 4, migrate: addAreas }
];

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
