// `Change[]` (src/state/diff.ts) → `WireChange[]`: field mapping (`mappers.ts`) plus tombstone
// translation (SYNC_DESIGN.md §6). A `delete` `Change` never reaches PocketBase as a delete — clients
// can't hard-delete since W2 — it becomes an `update` that sets `purgedAt` (tasks/projects) or
// `deletedAt` (tags).

import { tombstoneFieldOf } from './collections';
import { toInstantField, toRecordFields } from './mappers';
import type { WireChange } from './types';
import { SETTINGS_ID, type Change } from '../state/diff';

export interface WireContext {
  userId: string;
  /** One instant for the whole call: an Empty Trash's project and the tasks purged with it must share
   * exactly one `purgedAt` (SYNC_DESIGN §6, "one timestamp per unit" — D14 undo relies on it). */
  now: Date;
}

function tombstoneFields(
  collection: Change['collection'],
  nowIso: string
): Record<string, unknown> {
  const field = tombstoneFieldOf(collection);
  if (field === null) {
    throw new Error(`toWireChanges: '${collection}' is never deleted (it has no tombstone field)`);
  }
  return { [field]: nowIso };
}

/** The settings singleton has no id on the client (PE4): its changes carry `SETTINGS_ID`, and the record's
 * real id is the signed-in user's (PE1). Every other id passes through. */
function wireId(change: Change, ctx: WireContext): string {
  return change.collection === 'user_settings' && change.id === SETTINGS_ID
    ? ctx.userId
    : change.id;
}

export function toWireChanges(changes: Change[], ctx: WireContext): WireChange[] {
  const nowIso = toInstantField(ctx.now);
  const wire: WireChange[] = [];

  for (const change of changes) {
    if (change.op === 'create') {
      if (change.collection === 'user_settings') {
        throw new Error('toWireChanges: user_settings is created by the server, never the client');
      }
      wire.push({
        collection: change.collection,
        op: 'create',
        id: change.id,
        fields: { ...toRecordFields(change.collection, change.fields ?? {}), user: ctx.userId }
      });
      continue;
    }

    if (change.op === 'update') {
      const fields = toRecordFields(change.collection, change.fields ?? {});
      if (Object.keys(fields).length === 0) {
        // Nothing survived the mapping (e.g. an update that only touched a field this layer drops) —
        // sending an empty update would just bump `updated` for no reason (backend/CLAUDE.md: "updated
        // bumps on a no-op save").
        continue;
      }
      wire.push({ collection: change.collection, op: 'update', id: wireId(change, ctx), fields });
      continue;
    }

    // change.op === 'delete': every delete is a tombstone update (SYNC_DESIGN §6), sharing `ctx.now`.
    wire.push({
      collection: change.collection,
      op: 'update',
      id: change.id,
      fields: tombstoneFields(change.collection, nowIso)
    });
  }

  return wire;
}
