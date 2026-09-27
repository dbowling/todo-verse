// The PocketBase feature-flags source (roadmap F4, FEATURE_FLAGS.md §3): after sign-in, fetches
// `feature_flags` (system defaults) and the signed-in user's `user_feature_flags` (per-user overrides),
// merges them into the `FlagValues` shape `evaluate.ts` expects, caches the merge under
// `toverse.sync.v1.<userId>.flags` in the sync `KeyValueStore` (so an offline start uses the last known
// values), and keeps them live via realtime subscriptions on both collections plus a refetch on every
// `SyncEngine.onConnect` (§10.1's `PB_CONNECT` trigger — "flags recover exactly like sync does").
//
// Read-only end to end: nothing here ever writes to PocketBase or goes through the sync outbox (FF1 — only
// a superuser writes either collection). `src/sync/CLAUDE.md`'s hard rules are about the *data* sync
// engine (outbox durability, the overlay, tombstones); this module doesn't touch any of that machinery —
// it just borrows the same `KeyValueStore` namespace and the same `onConnect` recovery signal.

import type PocketBase from 'pocketbase';
import type { FlagValues } from '../evaluate';
import type { FlagMetaValues } from '../meta';
import { flagKeys, type FlagKey } from '../registry';
import type { KeyValueStore } from '../../sync/storage/types';
import { syncKey } from '../../sync/storage/types';
import type { FeatureFlagsResponse, UserFeatureFlagsResponse } from '../../sync/pb-types';

// Bumped from F4's `1` when F6 added `meta` to the cached shape — an older cache fails
// `isStoredFlagsCache` and is simply ignored (falls through to the live fetch), same as no cache at all.
const CACHE_SCHEMA_VERSION = 2;

interface StoredFlagsCache {
  schemaVersion: number;
  fetchedAt: string;
  system: FlagValues;
  user: FlagValues;
  meta: FlagMetaValues;
}

function isStoredFlagsCache(value: unknown): value is StoredFlagsCache {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.schemaVersion === CACHE_SCHEMA_VERSION &&
    typeof v.fetchedAt === 'string' &&
    !!v.system &&
    typeof v.system === 'object' &&
    !!v.user &&
    typeof v.user === 'object' &&
    !!v.meta &&
    typeof v.meta === 'object'
  );
}

/** Pure merge: `feature_flags` (system defaults plus F6's `userOptIn`/`title`/`details`, keyed by their
 * own `key` field) plus one user's `user_feature_flags` (which reference a flag by *record id*, not by
 * `key` — hence the id -> key lookup built from `flagsList`). Only registered keys are ever produced for
 * `system`/`user` (FEATURE_FLAGS.md §3: "Server keys not in the registry are ignored"); `meta` is keyed
 * by every flag's own key regardless, since `resolveFlagMetas` (which reads it) already filters to
 * registered keys itself. Exported for a focused unit test that doesn't need a real PocketBase. */
export function mergeFlagRecords(
  flagsList: FeatureFlagsResponse[],
  userFlagsList: UserFeatureFlagsResponse[]
): { system: FlagValues; user: FlagValues; meta: FlagMetaValues } {
  const registeredKeys = new Set<string>(flagKeys);
  const idToKey = new Map<string, string>();
  const system: FlagValues = {};
  const meta: FlagMetaValues = {};

  for (const record of flagsList) {
    idToKey.set(record.id, record.key);
    if (registeredKeys.has(record.key)) {
      system[record.key as FlagKey] = record.enabled;
    }
    meta[record.key] = {
      userOptIn: record.userOptIn,
      title: record.title,
      details: record.details
    };
  }

  const user: FlagValues = {};
  for (const record of userFlagsList) {
    const key = idToKey.get(record.flag);
    if (key && registeredKeys.has(key)) {
      user[key as FlagKey] = record.enabled;
    }
  }

  return { system, user, meta };
}

export interface FeatureFlagsSourceDeps {
  pb: PocketBase;
  store: KeyValueStore;
  userId: string;
  /** `SyncEngine.onConnect` — refetches on every `PB_CONNECT`, "the same way sync does" (§10.1). */
  onConnect(listener: () => void): () => void;
  /** Called with the cache on load (if any) and with every subsequent successful fetch. Never called with
   * `null`/omitted values — a fetch failure (offline, server down) just leaves the last-known values
   * (cache or previous fetch) in place, matching "an offline start uses the last known values". */
  onValues(values: { system: FlagValues; user: FlagValues; meta: FlagMetaValues }): void;
}

export interface FeatureFlagsSourceController {
  /** Loads the cache (if any) and calls `onValues` with it immediately, then attempts a live fetch and
   * subscribes to realtime + `onConnect`. Never rejects — a failed initial fetch (offline) just leaves
   * whatever the cache produced (or nothing, on a first-ever sign-in with no cache and no connectivity). */
  start(): Promise<void>;
  /** Unsubscribes realtime and `onConnect`. Safe to call more than once, and even if `start()` never
   * resolved (e.g. the component unmounted while the initial fetch was in flight). */
  stop(): Promise<void>;
}

const FLAGS_COLLECTION = 'feature_flags';
const USER_FLAGS_COLLECTION = 'user_feature_flags';

export function createFeatureFlagsSource(
  deps: FeatureFlagsSourceDeps
): FeatureFlagsSourceController {
  const key = syncKey(deps.userId, 'flags');
  let stopped = false;
  const unsubs: Array<() => void | Promise<void>> = [];

  async function loadCache(): Promise<void> {
    const raw = await deps.store.get<StoredFlagsCache>(key);
    if (stopped || !isStoredFlagsCache(raw)) return;
    deps.onValues({ system: raw.system, user: raw.user, meta: raw.meta });
  }

  async function fetchAndApply(): Promise<void> {
    try {
      const [flagsList, userFlagsList] = await Promise.all([
        deps.pb.collection(FLAGS_COLLECTION).getFullList<FeatureFlagsResponse>(),
        deps.pb.collection(USER_FLAGS_COLLECTION).getFullList<UserFeatureFlagsResponse>()
      ]);
      if (stopped) return;
      const merged = mergeFlagRecords(flagsList, userFlagsList);
      const cache: StoredFlagsCache = {
        schemaVersion: CACHE_SCHEMA_VERSION,
        fetchedAt: new Date().toISOString(),
        ...merged
      };
      await deps.store.set(key, cache);
      if (stopped) return;
      deps.onValues(merged);
    } catch (err) {
      // Offline, server unreachable, or a token that hasn't refreshed yet — leave the last-known values
      // (cache or a previous successful fetch) in place; `onConnect` and the realtime subscriptions below
      // retry this the same way the data sync engine recovers from the same conditions.
      console.warn('[flags] failed to fetch feature flags', err);
    }
  }

  async function subscribeRealtime(): Promise<void> {
    try {
      const unsubFlags = await deps.pb.collection(FLAGS_COLLECTION).subscribe('*', () => {
        void fetchAndApply();
      });
      if (stopped) {
        await unsubFlags();
        return;
      }
      unsubs.push(unsubFlags);

      const unsubUserFlags = await deps.pb.collection(USER_FLAGS_COLLECTION).subscribe('*', () => {
        void fetchAndApply();
      });
      if (stopped) {
        await unsubUserFlags();
        return;
      }
      unsubs.push(unsubUserFlags);
    } catch (err) {
      // Same tolerance as `fetchAndApply`: a dropped/never-established realtime connection isn't fatal —
      // `onConnect` (fired by the data sync engine's own realtime, which retries with backoff) is what
      // brings this back, exactly like `src/sync/inbound.ts`'s module doc describes for data sync itself.
      console.warn('[flags] failed to subscribe to feature flag changes', err);
    }
  }

  async function start(): Promise<void> {
    await loadCache();
    if (stopped) return;
    await fetchAndApply();
    if (stopped) return;
    await subscribeRealtime();
    if (stopped) return;
    unsubs.push(deps.onConnect(() => void fetchAndApply()));
  }

  async function stop(): Promise<void> {
    stopped = true;
    const toUnsub = unsubs.splice(0, unsubs.length);
    await Promise.all(toUnsub.map(unsub => Promise.resolve(unsub()).catch(() => {})));
  }

  return { start, stop };
}
