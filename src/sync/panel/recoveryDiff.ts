// B7.2 (SYNC_DESIGN.md §10.3): "the panel lists the records that exist in the slot but not on the server,
// or differ from it". A `RecoverySlot`'s `data` is the cache exactly as it stood right before the rollback
// replaced it (`resync.ts`'s `saveRecoverySlot`); comparing it against the *current* `ThingsData` (which by
// then reflects the server's post-rollback truth, since `runFull` always follows) tells the same story
// without a second server round trip. Pure, no I/O — the panel calls this with `useThings().data`.

import type { Item, Project, Tag, Task, ThingsData } from '../../models/types';
import type { Collection, RecoveryDiffEntry, RecoverySlot } from '../types';

/** Client field names compared per collection — everything a slot's record and the current one could
 * disagree on, in client terms (not the wire's `project`/`tags` renames — `differingFields` is meant for a
 * person reading the panel). */
const TASK_FIELDS: Array<keyof Task> = [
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
  'projectId',
  'tagIds',
  'isInbox',
  'subtasks'
];

const PROJECT_FIELDS: Array<keyof Project> = [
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
  'tagIds',
  'areaOrder'
];

const TAG_FIELDS: Array<keyof Tag> = ['name', 'isArea', 'areaOrder'];

function fieldsFor(collection: Collection): string[] {
  if (collection === 'tasks') return TASK_FIELDS;
  if (collection === 'projects') return PROJECT_FIELDS;
  return TAG_FIELDS;
}

function valueEqual(a: unknown, b: unknown): boolean {
  const aTime = a instanceof Date ? a.getTime() : a;
  const bTime = b instanceof Date ? b.getTime() : b;
  if (Array.isArray(aTime) && Array.isArray(bTime)) {
    return aTime.length === bTime.length && aTime.every((v, i) => v === bTime[i]);
  }
  if (
    aTime !== null &&
    bTime !== null &&
    typeof aTime === 'object' &&
    typeof bTime === 'object' &&
    !Array.isArray(aTime) &&
    !Array.isArray(bTime)
  ) {
    // A plain object, such as a project's `areaOrder` map.
    const aEntries = Object.entries(aTime as Record<string, unknown>);
    const bRecord = bTime as Record<string, unknown>;
    return (
      aEntries.length === Object.keys(bRecord).length &&
      aEntries.every(([k, v]) => v === bRecord[k])
    );
  }
  return aTime === bTime;
}

function diffRecord(
  collection: Collection,
  slotRecord: Item | Tag,
  current: Item | Tag | undefined
): RecoveryDiffEntry | null {
  const name = 'name' in slotRecord && slotRecord.name.trim() ? slotRecord.name : slotRecord.id;
  if (!current) {
    return { collection, id: slotRecord.id, name, status: 'missing' };
  }
  const fields = fieldsFor(collection);
  const slotBag = slotRecord as unknown as Record<string, unknown>;
  const currentBag = current as unknown as Record<string, unknown>;
  const differingFields = fields.filter(field => !valueEqual(slotBag[field], currentBag[field]));
  if (differingFields.length === 0) return null;
  return { collection, id: slotRecord.id, name, status: 'differs', differingFields };
}

/** Every record in `slot.data` that's missing from, or differs from, `current` — the current data being
 * whatever's in `ThingsData` by the time the panel renders (post-rollback, that's the server's truth).
 * Records only in `current` (created since the rollback) aren't shown: there's nothing to recover there. */
export function diffRecoverySlot(slot: RecoverySlot, current: ThingsData): RecoveryDiffEntry[] {
  const currentTasks = new Map(current.tasks.map(t => [t.id, t]));
  const currentProjects = new Map(current.projects.map(p => [p.id, p]));
  const currentTags = new Map(current.tags.map(t => [t.id, t]));

  const entries: RecoveryDiffEntry[] = [];
  for (const task of slot.data.tasks) {
    const diff = diffRecord('tasks', task, currentTasks.get(task.id));
    if (diff) entries.push(diff);
  }
  for (const project of slot.data.projects) {
    const diff = diffRecord('projects', project, currentProjects.get(project.id));
    if (diff) entries.push(diff);
  }
  for (const tag of slot.data.tags) {
    const diff = diffRecord('tags', tag, currentTags.get(tag.id));
    if (diff) entries.push(diff);
  }
  return entries;
}
