// Record ⇄ client conversions (DATA_MODEL.md §5.3–5.4). This is the one place that knows about
// PocketBase's on-the-wire shape: everywhere else in `src/sync` (and all of `src/state`) works with
// `Task`/`Project`/`Tag` or `Change`/`WireChange`. Tombstone fields (`purgedAt`, tag `deletedAt`) are
// server-only — `toTask`/`toProject`/`toTag` never put them on the client object; `isTombstone` reads them
// straight off the record instead.

import type { Importance, Project, Subtask, Tag, Task } from '../models/types';
import type { Collection } from '../state/diff';
import type { ProjectsResponse, TagsResponse, TasksResponse } from './pb-types';
import type { ServerRecord } from './types';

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

/** A record with its tombstone field set (tasks/projects: `purgedAt`; tags: `deletedAt`) is server-only
 * state, never a client record — SYNC_DESIGN.md §6. */
export function isTombstone(collection: Collection, record: ServerRecord<Collection>): boolean {
  if (collection === 'tags') {
    return (record as TagsResponse).deletedAt !== '';
  }
  return (record as TasksResponse | ProjectsResponse).purgedAt !== '';
}

export function toTag(record: TagsResponse): Tag {
  return { id: record.id, name: record.name };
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
  return { kind: 'project', ...sharedItemFields(record) };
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

    if (INSTANT_FIELD_KEYS.has(key)) {
      out[key] = toInstantField(value as Date | null);
      continue;
    }

    if (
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
