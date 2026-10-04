import { EMPTY_USER_SETTINGS } from '../models/preferences';
import type { Project, Task, ThingsData } from '../models/types';

// Explicit, field-by-field `Date` revival for the fields listed in `types.ts`'s `ItemBase` and
// DATA_MODEL.md §1.1/§5.4 (`deadline`, `upcomingAt`, `processedAt`, `deletedAt` are nullable;
// `createdAt` is required). Deliberately *not* a generic "does this string look like an ISO date"
// reviver applied to every field — that kind of reviver can misfire on a `name` or `notes` value a user
// happened to type that looks like a date.

const NULLABLE_DATE_KEYS = ['deadline', 'upcomingAt', 'processedAt', 'deletedAt'] as const;

// Compile-time guard: fails `npm run typecheck` if a `Date` field is added to (or removed from) Task or
// Project without updating the lists here, which would otherwise come back from a reload as a string.
type DateKeys<T> = { [K in keyof T]-?: T[K] extends Date | null ? K : never }[keyof T];
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const DATE_KEYS_ARE_EXHAUSTIVE: Exact<
  DateKeys<Task> | DateKeys<Project>,
  (typeof NULLABLE_DATE_KEYS)[number] | 'createdAt'
> = true;
void DATE_KEYS_ARE_EXHAUSTIVE;

function reviveNullableDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(value as string | number);
  return Number.isNaN(date.getTime()) ? null : date;
}

function reviveRequiredDate(value: unknown): Date {
  const date = new Date(value as string | number);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function reviveItemDates<T extends Record<string, unknown>>(raw: T): T {
  const next: Record<string, unknown> = { ...raw };
  for (const key of NULLABLE_DATE_KEYS) {
    if (key in next) next[key] = reviveNullableDate(next[key]);
  }
  if ('createdAt' in next) next.createdAt = reviveRequiredDate(next.createdAt);
  return next as T;
}

/** Turns the post-migration `data` payload (plain JSON — string dates, from `JSON.parse`) back into a
 * real `ThingsData` (real `Date`s). Runs *after* migrations, not before: migrations operate on the raw
 * JSON shape so they don't need to know or care about `Date` instances. */
export function deserializeThingsData(raw: unknown): ThingsData {
  const data = (raw ?? {}) as {
    tasks?: unknown[];
    projects?: unknown[];
    tags?: unknown[];
    settings?: ThingsData['settings'];
  };
  return {
    tasks: (data.tasks ?? []).map(task =>
      reviveItemDates(task as Record<string, unknown>)
    ) as unknown as Task[],
    projects: (data.projects ?? []).map(project =>
      reviveItemDates(project as Record<string, unknown>)
    ) as unknown as Project[],
    tags: (data.tags ?? []) as ThingsData['tags'],
    settings: { ...EMPTY_USER_SETTINGS, ...data.settings }
  };
}
