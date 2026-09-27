// F8's live "Ways of working" writer (FEATURE_FLAGS.md §6): writes or deletes the signed-in user's own
// `user_feature_flags` override directly against PocketBase — never through the sync outbox, since
// flags aren't sync data (F1/F6). `SyncedApp` constructs one of these per `pb`/`userId` pair and hands
// it to `FlagsRoot` via `setOptInWriter`, the same way it hands `setPbFlags` the read side.
//
// Unlike the read side (`pocketbase.ts`, which keeps a live merge in memory), this queries PocketBase
// directly on every write rather than tracking record ids client-side: two opt-in flags means at most
// two extra round trips per toggle, which is cheap next to keeping a second copy of "the current
// override's record id" in sync with realtime/cache updates for no real benefit.

import type PocketBase from 'pocketbase';
import type { FlagKey } from '../registry';
import type { OptInWriter } from '../FlagsRoot';

const FLAGS_COLLECTION = 'feature_flags';
const USER_FLAGS_COLLECTION = 'user_feature_flags';

async function findFlagId(pb: PocketBase, key: FlagKey): Promise<string> {
  const record = await pb
    .collection(FLAGS_COLLECTION)
    .getFirstListItem(pb.filter('key = {:key}', { key }));
  return record.id;
}

async function findOverrideId(
  pb: PocketBase,
  userId: string,
  flagId: string
): Promise<string | null> {
  try {
    const record = await pb
      .collection(USER_FLAGS_COLLECTION)
      .getFirstListItem(
        pb.filter('user = {:user} && flag = {:flag}', { user: userId, flag: flagId })
      );
    return record.id;
  } catch {
    // No override yet — `getFirstListItem` throws a 404 ClientResponseError, which is the expected
    // "using the default" state here, not a failure.
    return null;
  }
}

export function createOptInWriter(pb: PocketBase, userId: string): OptInWriter {
  return {
    async setOverride(key: FlagKey, enabled: boolean): Promise<void> {
      const flagId = await findFlagId(pb, key);
      const overrideId = await findOverrideId(pb, userId, flagId);
      if (overrideId) {
        await pb.collection(USER_FLAGS_COLLECTION).update(overrideId, { enabled });
      } else {
        await pb.collection(USER_FLAGS_COLLECTION).create({ user: userId, flag: flagId, enabled });
      }
    },

    async clearOverride(key: FlagKey): Promise<void> {
      const flagId = await findFlagId(pb, key);
      const overrideId = await findOverrideId(pb, userId, flagId);
      if (overrideId) {
        await pb.collection(USER_FLAGS_COLLECTION).delete(overrideId);
      }
      // No override to begin with — already "using the default"; nothing to do.
    }
  };
}
