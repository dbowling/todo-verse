// Record ⇄ client conversions (DATA_MODEL.md §5.3–5.4). This is the one place that knows about
// PocketBase's on-the-wire shape: everywhere else in `src/sync` (and all of `src/state`) works with
// `Task`/`Project`/`Tag` or `Change`/`WireChange`. Tombstone fields (`purgedAt`, tag `deletedAt`) are
// server-only — `toTask`/`toProject`/`toTag` never put them on the client object; `isTombstone`
// (`collections.ts`, the registry that knows each collection's tombstone field) reads them straight off the
// record instead.

import type {
  Importance,
  Project,
  Subtask,
  Tag,
  Task,
  UrgencyWindow,
  UserSettings,
  Weekday
} from '../models/types';
import type { Collection } from '../state/diff';
import type {
  ProjectsResponse,
  TagsResponse,
  TasksResponse,
  UserSettingsResponse
} from './pb-types';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Day-only fields (`deadline`, `upcomingAt`, DATA_MODEL §5.4): written as `YYYY-MM-DD 12:00:00.000Z`
 * (UTC noon) using the `Date`'s *local* calendar day, so no time zone reading it back ever rounds to the
 * wrong day. Mirrors `scripts/export-fixtures.ts`'s `toDayField` — kept as a separate copy here (rather
 * than a shared import) because that script runs under Node's type-stripping loader with no build step,
 * and importing from `src/sync` risks pulling in code that loader can't run unmodified; if that ever
 * turns out not to be a problem, this and `export-fixtures.ts`'s copy should merge into one. */
export function toDayField(d: Date | null): string {
  if (!d) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 12:00:00.000Z`;
}

/** Reads a day-only field back as a local-midnight `Date` of the *UTC* calendar date the field stores
 * (the inverse of `toDayField`: the value was written at UTC noon specifically so its UTC calendar date
 * never differs from the local day it represents, for any time zone). */
export function fromDayField(value: string | undefined | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** Instant fields (`processedAt`, `deletedAt`, `created`): plain ISO conversion, `""` ⇄ `null`. */
export function toInstantField(d: Date | null): string {
  return d ? d.toISOString() : '';
}

export function fromInstantField(value: string | undefined | null): Date | null {
  return value ? new Date(value) : null;
}

/** `importance` (E4, DATA_MODEL §5.3): `null` <-> `""`. **`null` means "undecided" on purpose**
 * (VIEWS_SPEC EM3): PocketBase stores an unset select as `""`, and that empty value must come back as
 * `null` — the matrix's Unsorted tray — never as `'notImportant'` or any default. A value this build does
 * not know (a newer server) is treated as undecided rather than trusted. */
export function toImportanceField(importance: Importance): string {
  return importance ?? '';
}

export function fromImportanceField(value: string | undefined | null): Importance {
  return value === 'notImportant' || value === 'important' || value === 'committed' ? value : null;
}

export function recordKey(collection: Collection, id: string): string {
  return `${collection}/${id}`;
}

/** `Tag.areaOrder` (AF1, AREAS_AND_OKRS §3.6): `null` <-> `""` (PocketBase stores an unset text as `""`). */
export function toAreaOrderField(areaOrder: string | null): string {
  return areaOrder ?? '';
}

export function fromAreaOrderField(value: string | undefined | null): string | null {
  return value ? value : null;
}

/** `Project.areaOrder` (AF1): a json map of area tag id -> key. null/absent (a record written before the
 * migration, or without it) reads as `{}`, and only string values are kept so a malformed value from a
 * newer server cannot break a comparison. */
export function fromProjectAreaOrderField(value: unknown): Record<string, string> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  );
}

export function toTag(record: TagsResponse): Tag {
  return {
    id: record.id,
    name: record.name,
    isArea: record.isArea ?? false,
    areaOrder: fromAreaOrderField(record.areaOrder)
  };
}

function sharedItemFields(record: TasksResponse | ProjectsResponse) {
  return {
    id: record.id,
    name: record.name ?? '',
    notes: record.notes ?? '',
    order: record.order,
    status: record.status,
    when: record.when,
    isDeleted: record.isDeleted ?? false,
    deadline: fromDayField(record.deadline),
    upcomingAt: fromDayField(record.upcomingAt),
    processedAt: fromInstantField(record.processedAt),
    deletedAt: fromInstantField(record.deletedAt),
    importance: fromImportanceField(record.importance),
    createdAt: new Date(record.created),
    tagIds: record.tags ?? []
  };
}

export function toProject(record: ProjectsResponse): Project {
  return {
    kind: 'project',
    ...sharedItemFields(record),
    areaOrder: fromProjectAreaOrderField(record.areaOrder)
  };
}

export function toTask(record: TasksResponse): Task {
  return {
    kind: 'task',
    ...sharedItemFields(record),
    isInbox: record.isInbox ?? false,
    projectId: record.project || null,
    subtasks: (record.subtasks as Subtask[] | null | undefined) ?? []
  };
}

/** `weekStartsOn` (PREFERENCES.md §5.2, PE3): `0..6` ⇄ `sunday..saturday`, index = value. */
const WEEKDAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
] as const;

/** `urgencyWindow`: days (today counting as day 1) ⇄ the select's named values. */
const URGENCY_WINDOW_NAMES = { 1: 'today', 2: '2days', 3: '3days', 7: '7days' } as const;

export function toWeekStartsOnField(day: Weekday | null): string {
  return day === null ? '' : WEEKDAY_NAMES[day];
}

/** A value this build does not know (a newer server) reads as unset, i.e. the default (PE3). */
export function fromWeekStartsOnField(value: string | undefined | null): Weekday | null {
  const index = WEEKDAY_NAMES.indexOf(value as (typeof WEEKDAY_NAMES)[number]);
  return index === -1 ? null : (index as Weekday);
}

export function toUrgencyWindowField(days: UrgencyWindow | null): string {
  return days === null ? '' : URGENCY_WINDOW_NAMES[days];
}

export function fromUrgencyWindowField(value: string | undefined | null): UrgencyWindow | null {
  const entry = Object.entries(URGENCY_WINDOW_NAMES).find(([, name]) => name === value);
  return entry ? (Number(entry[0]) as UrgencyWindow) : null;
}

export function toUserSettings(record: UserSettingsResponse): UserSettings {
  return {
    weekStartsOn: fromWeekStartsOnField(record.weekStartsOn),
    urgencyWindow: fromUrgencyWindowField(record.urgencyWindow)
  };
}

/** Fields every client field bag (`Change.fields`, `TASK_FIELD_KEYS`/`PROJECT_FIELD_KEYS`/
 * `TAG_FIELD_KEYS` — `src/state/fieldDiff.ts`) may carry that never reach a PocketBase record body: a
 * `create`'s `kind` (implicit in the collection) and `createdAt` (PocketBase manages `created` itself). */
const DROPPED_CLIENT_KEYS = new Set(['kind', 'createdAt', 'id']);

const DAY_FIELD_KEYS = new Set(['deadline', 'upcomingAt']);
const INSTANT_FIELD_KEYS = new Set(['processedAt', 'deletedAt']);

/** Maps a partial client field bag (as found in a `Change`'s `fields`) to PocketBase record fields:
 * renames `projectId`/`tagIds`, converts date fields per §5.4, drops `createdAt`/`kind`/`id`. Throws on an
 * unknown key so a new client field can't silently fail to sync — it has to be mapped here on purpose. */
export function toRecordFields(
  collection: Collection,
  clientFields: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  if (collection === 'user_settings') {
    for (const [key, value] of Object.entries(clientFields)) {
      if (key === 'weekStartsOn') {
        out.weekStartsOn = toWeekStartsOnField(value as Weekday | null);
      } else if (key === 'urgencyWindow') {
        out.urgencyWindow = toUrgencyWindowField(value as UrgencyWindow | null);
      } else {
        throw new Error(
          `toRecordFields: unmapped client field '${key}' for collection '${collection}'`
        );
      }
    }
    return out;
  }

  for (const [key, value] of Object.entries(clientFields)) {
    if (DROPPED_CLIENT_KEYS.has(key)) {
      continue;
    }

    if (key === 'projectId') {
      if (collection !== 'tasks') {
        throw new Error(
          `toRecordFields: 'projectId' is only valid for tasks, got collection '${collection}'`
        );
      }
      out.project = value === null ? '' : value;
      continue;
    }

    if (key === 'tagIds') {
      out.tags = value;
      continue;
    }

    if (DAY_FIELD_KEYS.has(key)) {
      out[key] = toDayField(value as Date | null);
      continue;
    }

    if (key === 'importance') {
      // `null` (undecided, on purpose: EM3) is sent as `""`, which clears the select on the server.
      out.importance = toImportanceField(value as Importance);
      continue;
    }

    if (key === 'areaOrder' && collection === 'tags') {
      // `null` (not an area) is sent as `""`; a project's `areaOrder` is a json map and goes as is.
      out.areaOrder = toAreaOrderField(value as string | null);
      continue;
    }

    if (INSTANT_FIELD_KEYS.has(key)) {
      out[key] = toInstantField(value as Date | null);
      continue;
    }

    if (
      key === 'isArea' ||
      (key === 'areaOrder' && collection === 'projects') ||
      key === 'name' ||
      key === 'notes' ||
      key === 'order' ||
      key === 'status' ||
      key === 'when' ||
      key === 'isDeleted' ||
      key === 'isInbox' ||
      key === 'subtasks'
    ) {
      out[key] = value;
      continue;
    }

    throw new Error(
      `toRecordFields: unmapped client field '${key}' for collection '${collection}'`
    );
  }

  return out;
}
