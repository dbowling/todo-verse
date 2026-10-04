// Readable labels for the sync panel and per-record dialog (B7.1): a reducer action type
// (`OutboxUnit.actionType`, one of `src/state/reducer.ts`'s `Action['type']`, plus the synthetic types this
// layer adds — `UNDO_DELETE` for `SyncEngine.undoDelete`, `UNMIGRATABLE_OUTBOX` for a quarantined outbox
// that failed to load — SYNC_DESIGN.md §16's B5a note) becomes a short user-facing phrase, and a
// `collection`/`id` becomes the record's current name, falling back to the id when the record isn't (or
// isn't any longer) in `ThingsData` — a purged/deleted record, or one from another user's test fixture.
// The raw action type stays available (the caller renders it in a `<details>` disclosure) for debugging.

import type { ThingsData } from '../../models/types';
import type { Collection, WireChange } from '../types';

/** One phrase per local `Action['type']` (`src/state/reducer.ts`) that can reach the outbox — every
 * `REMOTE_ACTION_TYPES` member never does (§4 rule 1), so none of those need an entry here — plus the
 * synthetic types this layer itself enqueues. */
const ACTION_LABELS: Record<string, string> = {
  SET_ITEM_NAME: 'Renamed an item',
  SET_ITEM_NOTES: 'Edited notes',
  MARK_ITEMS_AS: 'Changed status',
  SET_ITEMS_DEADLINE: 'Set a deadline',
  SET_ITEMS_IMPORTANCE: 'Changed importance',
  SET_ITEMS_IMPORTANCE_AND_DEADLINE: 'Sorted in the matrix',
  COMMIT_ITEMS: 'Committed',
  UNCOMMIT_ITEMS: 'Uncommitted',
  REORDER_ITEMS: 'Reordered items',
  DELETE_ITEMS: 'Moved to Trash',
  UNDELETE_ITEMS: 'Restored from Trash',
  DESTROY_DELETED_ITEMS: 'Emptied the Trash',
  SET_ITEMS_WHEN: 'Rescheduled',
  ADD_ITEM_TAG: 'Added a tag',
  REMOVE_ITEM_TAG: 'Removed a tag',
  SET_ITEM_TAGS: 'Changed tags',
  MOVE_TASKS_TO_INBOX: 'Moved to Inbox',
  MOVE_TASKS_TO_PROJECT: 'Moved to a project',
  CREATE_TASK: 'Added a to-do',
  CREATE_PROJECT: 'Added a project',
  CREATE_TAG: 'Added a tag',
  SET_TAG_NAME: 'Renamed a tag',
  CREATE_AREA: 'Added an area',
  SET_TAG_IS_AREA: 'Changed an area',
  REORDER_AREAS: 'Reordered areas',
  REORDER_AREA_PROJECTS: 'Reordered projects in an area',
  DELETE_TAG: 'Deleted a tag',
  UPDATE_TASK: 'Edited a to-do',
  UPDATE_PROJECT: 'Edited a project',
  SET_PREFERENCES: 'Changed a preference',
  // Synthetic, added by this layer (never a reducer `Action['type']`):
  UNDO_DELETE: 'Restored a deleted item',
  UNMIGRATABLE_OUTBOX: 'Unreadable saved changes'
};

function humanize(actionType: string): string {
  const words = actionType.toLowerCase().split('_').filter(Boolean);
  if (words.length === 0) return actionType;
  return words[0].charAt(0).toUpperCase() + words[0].slice(1) + ' ' + words.slice(1).join(' ');
}

/** A user-facing phrase for an outbox/quarantine unit's action type. Falls back to a humanized version of
 * the raw type for anything not in `ACTION_LABELS` (forward-compatible with a new reducer action this file
 * hasn't been updated for yet) rather than showing nothing. */
export function describeAction(actionType: string): string {
  return ACTION_LABELS[actionType] ?? humanize(actionType);
}

/** The record's current name in `data` (SYNC_DESIGN.md's ThingsData), falling back to the raw id when the
 * record can't be found there — a purged task/project or a deleted tag never enters `ThingsData` (§6), so
 * this is the common case for anything shown in Recovery or Recently deleted. An empty name (the user never
 * typed one) also falls back to the id, since an empty string reads as nothing at all in a list. */
export function recordName(collection: Collection, id: string, data: ThingsData): string {
  // The settings singleton is addressed by the user's id, which means nothing to a person.
  if (collection === 'user_settings') return 'Preferences';
  const list =
    collection === 'tasks' ? data.tasks : collection === 'projects' ? data.projects : data.tags;
  const record = (list as Array<{ id: string; name: string }>).find(r => r.id === id);
  return record?.name?.trim() ? record.name : id;
}

/** Every distinct `collection/id` a unit's changes touch, rendered as record names joined with ", " —
 * replaces the raw `tasks/<id>` summary line in the panel/dialog. */
export function describeChangedRecords(changes: WireChange[], data: ThingsData): string {
  const keys = [...new Set(changes.map(c => `${c.collection}/${c.id}`))];
  return keys
    .map(key => {
      const [collection, id] = key.split('/') as [Collection, string];
      return recordName(collection, id, data);
    })
    .join(', ');
}
