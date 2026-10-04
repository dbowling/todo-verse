// Shared field-level "what changed" helper. Used by:
//   - `useTaskEditor().changes()` (src/state/ThingsProvider.tsx) — so committing an edit sends only the
//     fields the user actually touched, instead of overwriting the whole record (and clobbering a
//     concurrent edit from another device).
//   - `diffThingsData` (src/state/diff.ts) — so a sync adapter only has to write changed fields.

/** Deep-equality tuned for the field types that appear on `Task`/`Project`/`Tag`: primitives, `Date`
 * (compared by `getTime()`), `tagIds: string[]`, and `subtasks: Subtask[]` (array of plain objects). */
export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }

  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((value, index) => valuesEqual(value, b[index]));
  }

  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keysA = Object.keys(a as Record<string, unknown>);
    const keysB = Object.keys(b as Record<string, unknown>);
    if (keysA.length !== keysB.length) {
      return false;
    }
    return keysA.every(key =>
      valuesEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    );
  }

  return false;
}

/** Returns an object containing only the `keys` whose value differs between `before` and `after`
 * (deep-compared with `valuesEqual`), with `after`'s value. */
export function diffChangedFields<T extends object, K extends keyof T>(
  before: T,
  after: T,
  keys: readonly K[]
): Partial<Pick<T, K>> {
  const changed: Partial<Pick<T, K>> = {};
  for (const key of keys) {
    if (!valuesEqual(before[key], after[key])) {
      changed[key] = after[key];
    }
  }
  return changed;
}

/** Picks `keys` off `obj` verbatim (no comparison) — used for the "create" side of a diff, where every
 * field is "changed" relative to nonexistence. */
export function pickFields<T extends object, K extends keyof T>(
  obj: T,
  keys: readonly K[]
): Pick<T, K> {
  const picked = {} as Pick<T, K>;
  for (const key of keys) {
    picked[key] = obj[key];
  }
  return picked;
}

/** The `TaskPatch`/`ProjectPatch`/`Tag`-name field sets, shared by `diffThingsData` and
 * `useTaskEditor().changes()` so both agree on what counts as a "field" of each record kind. */
export const TASK_FIELD_KEYS = [
  'name',
  'notes',
  'order',
  'status',
  'when',
  'isDeleted',
  'deadline',
  'importance',
  'upcomingAt',
  'processedAt',
  'deletedAt',
  'createdAt',
  'tagIds',
  'projectId',
  'isInbox',
  'subtasks'
] as const;

export const PROJECT_FIELD_KEYS = [
  'name',
  'notes',
  'order',
  'status',
  'when',
  'isDeleted',
  'deadline',
  'importance',
  'upcomingAt',
  'processedAt',
  'deletedAt',
  'createdAt',
  'tagIds',
  'areaOrder'
] as const;

export const TAG_FIELD_KEYS = ['name', 'isArea', 'areaOrder'] as const;

/** The synced preferences (`UserSettings`, PREFERENCES.md §2). A new preference is added here too. */
export const USER_SETTINGS_FIELD_KEYS = ['weekStartsOn', 'urgencyWindow'] as const;

/** Same as `TASK_FIELD_KEYS`/`PROJECT_FIELD_KEYS` minus `createdAt` — matches `TaskPatch`/`ProjectPatch`
 * (`src/state/reducer.ts`) and `TaskDraft` (`src/state/ThingsProvider.tsx`), neither of which allow
 * rewriting `createdAt`. Used by `useTaskEditor().changes()`. */
export const TASK_PATCH_KEYS = TASK_FIELD_KEYS.filter(key => key !== 'createdAt') as Exclude<
  (typeof TASK_FIELD_KEYS)[number],
  'createdAt'
>[];

export const PROJECT_PATCH_KEYS = PROJECT_FIELD_KEYS.filter(key => key !== 'createdAt') as Exclude<
  (typeof PROJECT_FIELD_KEYS)[number],
  'createdAt'
>[];
