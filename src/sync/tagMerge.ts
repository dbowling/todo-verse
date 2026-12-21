// Duplicate tag name resolution (SYNC_DESIGN.md §12): two offline devices each create a tag with the same
// (trimmed, case-insensitive) name. `engine.ts` calls `resolveTagConflict` when a batch fails with a
// `tagConflict` `SyncError` (`batch.ts`'s `classifyError`); this module does the lookup, the remote
// `mergeTag` action, and the (awaited) outbox rewrite. The caller resends afterwards.

import type PocketBase from 'pocketbase';
import type { PendingView } from './outbox';
import type { ServerRecord } from './types';

export interface TagMergeSyncTarget {
  /** Remote action — never produces an `onLocalChange` (§4 rule 1). */
  mergeTag(fromId: string, toId: string): void;
}

export interface TagMergeDeps {
  pb: PocketBase;
  outbox: PendingView;
  /** `Outbox.rewriteTag`, awaited by the caller before it resends (§12 step 3). */
  rewriteOutboxTag(localId: string, existingId: string, winnerIsArea: boolean): Promise<boolean>;
  sync: TagMergeSyncTarget;
}

export interface TagMergeResult {
  existingId: string;
}

function normalize(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * §12: `localId` is the tag this device tried to create whose name collided on the server. Finds the
 * user's live tag with the same trimmed, case-insensitive name, merges `localId` into it locally
 * (`sync.mergeTag`, a remote action) and rewrites the outbox (awaited) so future sends use the existing
 * id. Returns `null` if no matching live tag is found (shouldn't happen for a genuine
 * `validation_not_unique` on `name`, but there's nothing safe to do about it here beyond leaving the unit
 * where the caller's normal error handling — isolation/quarantine — can take over).
 */
export async function resolveTagConflict(
  deps: TagMergeDeps,
  localId: string
): Promise<TagMergeResult | null> {
  const pending = deps.outbox.pending('tags', localId);
  const localName = typeof pending?.fields.name === 'string' ? pending.fields.name : null;
  if (!localName) return null;

  const target = normalize(localName);
  const tags = await deps.pb.collection('tags').getFullList<ServerRecord<'tags'>>();
  const match = tags.find(tag => tag.id !== localId && normalize(tag.name) === target);
  if (!match) return null;

  deps.sync.mergeTag(localId, match.id);
  // AF7: the survivor is an area if either tag was. The dropped create's `isArea`/`areaOrder` never reached
  // the server, so when the survivor isn't one the rewrite turns them into an update of it.
  await deps.rewriteOutboxTag(localId, match.id, match.isArea === true);
  return { existingId: match.id };
}
