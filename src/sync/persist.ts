// Persisted engine state (SYNC_DESIGN.md §7): `meta` (the overlay's per-record bookkeeping and cursors)
// and `recovery` (rollback recovery slots, §10.3). The cache reuses W1's `Snapshot` shape directly
// (`src/persistence/types.ts`) since it's the same "last known merged `ThingsData`" this layer needs —
// no separate cache format. Every value carries its own `schemaVersion` (§7) so a future format change
// can migrate independently; there's exactly one version of each so far, so there's nothing to migrate
// yet — bump the constant and add a step here the same way `src/persistence/migrations.ts` documents if
// that changes.

import type { KeyValueStore } from './storage/types';
import { syncKey } from './storage/types';
import type { Collection, MetaState, RecoverySlot } from './types';
import type { Snapshot } from '../persistence/types';
import { EMPTY_USER_SETTINGS } from '../models/preferences';
import type { ThingsData } from '../models/types';

export const EMPTY_META: MetaState = { records: {}, cursor: {}, lastFullSyncAt: null };

const META_SCHEMA_VERSION = 1;
const CACHE_SCHEMA_VERSION = 1;
const RECOVERY_SCHEMA_VERSION = 1;
/** §7: "at most 5", newest first. */
export const RECOVERY_MAX_SLOTS = 5;

interface StoredMeta {
  schemaVersion: number;
  state: MetaState;
}

interface StoredRecovery {
  schemaVersion: number;
  slots: RecoverySlot[];
}

function isMetaState(value: unknown): value is MetaState {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    !!v.records &&
    typeof v.records === 'object' &&
    !!v.cursor &&
    typeof v.cursor === 'object' &&
    (v.lastFullSyncAt === null || typeof v.lastFullSyncAt === 'string')
  );
}

/** Loads/saves the overlay's `MetaState` (§7, §9). A stored value that doesn't parse as `MetaState` (any
 * schema version this build doesn't understand, or plain corruption) is treated as absent — falling back
 * to `EMPTY_META` just means the next resync does a full refetch, which is always safe. */
export class MetaStore {
  constructor(
    private readonly store: KeyValueStore,
    private readonly userId: string
  ) {}

  private key(): string {
    return syncKey(this.userId, 'meta');
  }

  async load(): Promise<MetaState> {
    const raw = await this.store.get<StoredMeta>(this.key());
    if (!raw || typeof raw !== 'object' || !isMetaState(raw.state)) {
      return EMPTY_META;
    }
    return raw.state;
  }

  async save(state: MetaState): Promise<void> {
    await this.store.set(this.key(), { schemaVersion: META_SCHEMA_VERSION, state });
  }
}

/** Loads/saves the cache (§7): the last known merged `ThingsData`, in the same `Snapshot` shape W1's
 * browser persistence uses. Debounced 250 ms after `onDataChange` and flushed on `pagehide` — the debounce
 * itself lives in `engine.ts`, this class only does the actual read/write. */
export class CacheStore {
  constructor(
    private readonly store: KeyValueStore,
    private readonly userId: string
  ) {}

  private key(): string {
    return syncKey(this.userId, 'cache');
  }

  async load(): Promise<ThingsData | null> {
    const raw = await this.store.get<Snapshot>(this.key());
    if (!raw || typeof raw !== 'object' || !raw.data) return null;
    // A cache written before P2 has no `settings`: read it as every preference unset.
    return { ...raw.data, settings: { ...EMPTY_USER_SETTINGS, ...raw.data.settings } };
  }

  async save(data: ThingsData, now: Date): Promise<void> {
    const snapshot: Snapshot = {
      schemaVersion: CACHE_SCHEMA_VERSION,
      savedAt: now.toISOString(),
      data
    };
    await this.store.set(this.key(), snapshot);
  }
}

export interface RecoverySlotInput {
  reason: RecoverySlot['reason'];
  data: ThingsData;
  outbox: RecoverySlot['outbox'];
  serverCounts: Record<Collection, number>;
  knownCounts: Record<Collection, number>;
}

/** Loads/appends/discards recovery slots (§7, §10.3): newest first, at most `RECOVERY_MAX_SLOTS`. */
export class RecoveryStore {
  constructor(
    private readonly store: KeyValueStore,
    private readonly userId: string
  ) {}

  private key(): string {
    return syncKey(this.userId, 'recovery');
  }

  async list(): Promise<RecoverySlot[]> {
    const raw = await this.store.get<StoredRecovery>(this.key());
    return raw?.slots ?? [];
  }

  async add(input: RecoverySlotInput, id: string, now: Date): Promise<RecoverySlot> {
    const slot: RecoverySlot = { id, createdAt: now.toISOString(), ...input };
    const slots = [slot, ...(await this.list())].slice(0, RECOVERY_MAX_SLOTS);
    await this.store.set(this.key(), { schemaVersion: RECOVERY_SCHEMA_VERSION, slots });
    return slot;
  }

  async discard(id: string): Promise<void> {
    const slots = (await this.list()).filter(slot => slot.id !== id);
    await this.store.set(this.key(), { schemaVersion: RECOVERY_SCHEMA_VERSION, slots });
  }

  /** B7.2: marks one slot's one-time rollback banner (§10.3 step 4) as dismissed, persisted so it doesn't
   * reappear on the next load. A no-op if the slot is gone (already discarded). */
  async markBannerDismissed(id: string): Promise<RecoverySlot[]> {
    const slots = (await this.list()).map(slot =>
      slot.id === id ? { ...slot, bannerDismissed: true } : slot
    );
    await this.store.set(this.key(), { schemaVersion: RECOVERY_SCHEMA_VERSION, slots });
    return slots;
  }
}
