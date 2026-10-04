// The outbox: durable storage for unconfirmed local writes (SYNC_DESIGN.md §7, §8.1), the pending map the
// overlay reads to rebase server records over in-flight local edits (§9), and the outbox-rewrite half of
// duplicate-tag-name resolution (§12). Nothing here does network I/O — `batch.ts` builds requests from
// what `units()`/`pending()` expose, and the engine (B5b) drives `enqueue`/`confirm`/`recordFailure`.

import { isTombstoneFields } from './collections';
import type { KeyValueStore } from './storage/types';
import { syncKey } from './storage/types';
import type { Collection, OutboxUnit, QuarantineEntry, SyncError, WireChange } from './types';

const SCHEMA_VERSION = 1;

interface StoredOutbox {
  schemaVersion: number;
  nextSeq: number;
  units: OutboxUnit[];
}

/** Ordered list of migration steps for a stored outbox, mirroring `src/persistence/migrations.ts`'s
 * shape. Empty for now — `OUTBOX_SCHEMA_VERSION` is 1 and always has been. */
export interface OutboxMigrationStep {
  version: number;
  migrate(raw: unknown): unknown;
}
export const OUTBOX_MIGRATIONS: OutboxMigrationStep[] = [];

function isStoredOutboxShape(value: unknown): value is StoredOutbox {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.schemaVersion === 'number' && typeof v.nextSeq === 'number' && Array.isArray(v.units)
  );
}

function migrate(raw: unknown, fromVersion: number): unknown {
  return [...OUTBOX_MIGRATIONS]
    .sort((a, b) => a.version - b.version)
    .filter(step => step.version > fromVersion)
    .reduce((data, step) => step.migrate(data), raw);
}

/** The merged view of one record's queued + in-flight fields, as the overlay needs it (§9). `fields` are
 * record-shaped (post `toRecordFields`), later unit wins per field. */
export interface PendingRecord {
  create: boolean;
  tombstone: boolean;
  fields: Record<string, unknown>;
}

/** What the overlay depends on from the outbox — kept as a narrow interface so overlay tests can hand it
 * a literal instead of a real `Outbox`. */
export interface PendingView {
  pending(collection: Collection, id: string): PendingRecord | undefined;
  pendingKeys(): string[];
}

function isKeyMap(value: unknown): value is Record<string, string> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function keyOf(collection: Collection, id: string): string {
  return `${collection}/${id}`;
}

export class Outbox implements PendingView {
  private nextSeq: number;
  private list: OutboxUnit[];
  private inFlight = new Set<number>();

  private constructor(
    private readonly store: KeyValueStore,
    private readonly userId: string,
    nextSeq: number,
    units: OutboxUnit[]
  ) {
    this.nextSeq = nextSeq;
    this.list = units;
  }

  /** Loads the outbox for `userId`. A stored value that fails shape validation or migration is *not*
   * dropped — it's returned as `unmigratable` so the caller can quarantine it whole (§7: "An outbox that
   * can't be migrated is moved to quarantine whole, never dropped"). */
  static async open(
    store: KeyValueStore,
    userId: string
  ): Promise<{ outbox: Outbox; unmigratable: unknown | null }> {
    const raw = await store.get<StoredOutbox>(syncKey(userId, 'outbox'));
    if (raw === undefined) {
      return { outbox: new Outbox(store, userId, 1, []), unmigratable: null };
    }

    if (!isStoredOutboxShape(raw)) {
      return { outbox: new Outbox(store, userId, 1, []), unmigratable: raw };
    }

    try {
      const migrated = migrate(raw, raw.schemaVersion);
      if (!isStoredOutboxShape(migrated)) {
        return { outbox: new Outbox(store, userId, 1, []), unmigratable: raw };
      }
      return {
        outbox: new Outbox(store, userId, migrated.nextSeq, migrated.units),
        unmigratable: null
      };
    } catch {
      return { outbox: new Outbox(store, userId, 1, []), unmigratable: raw };
    }
  }

  private async persist(): Promise<void> {
    const value: StoredOutbox = {
      schemaVersion: SCHEMA_VERSION,
      nextSeq: this.nextSeq,
      units: this.list
    };
    await this.store.set(syncKey(this.userId, 'outbox'), value);
  }

  get size(): number {
    return this.list.length;
  }

  units(): OutboxUnit[] {
    return this.list.map(unit => structuredClone(unit));
  }

  /** Seqs currently in the batch most recently sent to `sendBatch` (§8.3) — the sync panel's "in flight
   * or queued" column (SYNC_DESIGN.md §14) reads this to tell a unit that's actually on the wire from one
   * still waiting its turn. Cleared by `clearInFlight()` once that batch's response (success or failure)
   * comes back. */
  inFlightSeqs(): number[] {
    return [...this.inFlight];
  }

  async enqueue(
    actionType: string,
    changes: WireChange[],
    createdAt: Date
  ): Promise<OutboxUnit | null> {
    if (changes.length === 0) {
      return null;
    }
    const unit: OutboxUnit = {
      seq: this.nextSeq++,
      createdAt: createdAt.toISOString(),
      actionType,
      changes,
      attempts: 0
    };
    this.list.push(unit);
    await this.persist();
    return structuredClone(unit);
  }

  markInFlight(seqs: number[]): void {
    for (const seq of seqs) {
      this.inFlight.add(seq);
    }
  }

  clearInFlight(): void {
    this.inFlight.clear();
  }

  /** Removes whole units, or — for a split unit (`batch.ts`'s `BatchCover.ids`) — only the covered
   * record's changes, removing the unit once nothing is left in it. */
  async confirm(covers: Array<{ seq: number; ids?: string[] }>): Promise<void> {
    for (const cover of covers) {
      const index = this.list.findIndex(u => u.seq === cover.seq);
      if (index === -1) continue;

      if (!cover.ids) {
        this.list.splice(index, 1);
        this.inFlight.delete(cover.seq);
        continue;
      }

      const idSet = new Set(cover.ids);
      const unit = this.list[index];
      const remaining = unit.changes.filter(c => !idSet.has(keyOf(c.collection, c.id)));
      if (remaining.length === 0) {
        this.list.splice(index, 1);
        this.inFlight.delete(cover.seq);
      } else {
        this.list[index] = { ...unit, changes: remaining };
      }
    }
    await this.persist();
  }

  async recordFailure(seq: number, error: SyncError): Promise<void> {
    const index = this.list.findIndex(u => u.seq === seq);
    if (index === -1) return;
    const unit = this.list[index];
    this.list[index] = { ...unit, attempts: unit.attempts + 1, lastError: error };
    await this.persist();
  }

  /** Removes and returns a unit whole (for quarantine). */
  async take(seq: number): Promise<OutboxUnit | undefined> {
    const index = this.list.findIndex(u => u.seq === seq);
    if (index === -1) return undefined;
    const [unit] = this.list.splice(index, 1);
    this.inFlight.delete(seq);
    await this.persist();
    return unit;
  }

  /** Appends `unit` at the end with a fresh seq (quarantine "Retry"). */
  async requeue(unit: OutboxUnit): Promise<OutboxUnit> {
    const requeued: OutboxUnit = {
      ...unit,
      seq: this.nextSeq++,
      attempts: 0,
      lastError: undefined
    };
    this.list.push(requeued);
    await this.persist();
    return structuredClone(requeued);
  }

  /** §11's lost-response retry: rewrites every queued `create` of `collection/id` into an `update` (same
   * fields, minus `user` — mirrors `batch.ts`'s `rewriteCreateAsUpdate`, kept in sync with it since a
   * `create` that got an `alreadyExists` response is this device's own earlier write landing after its
   * response was lost, so the durable outbox record must stop claiming it as a create too, not just the
   * one in-flight request). A no-op (returns `false`) if nothing matches. Awaits persist. */
  async rewriteCreateAsUpdate(collection: Collection, id: string): Promise<boolean> {
    let changed = false;
    const next = this.list.map(unit => {
      const changes = unit.changes.map(change => {
        if (change.collection !== collection || change.id !== id || change.op !== 'create') {
          return change;
        }
        changed = true;
        const { user: _user, ...fields } = change.fields as Record<string, unknown>;
        return { collection, op: 'update' as const, id, fields };
      });
      return { ...unit, changes };
    });
    if (changed) {
      this.list = next;
      await this.persist();
    }
    return changed;
  }

  /** §12: two offline devices created a tag with the same name. Drops every `create` of
   * `tags/localId`, replaces `localId` with `existingId` in every pending `tags` field (deduping,
   * order preserved) and in every pending project `areaOrder` map (the key moves; an existing
   * `existingId` key keeps its value), and drops updates that were *only* to the now-gone tag. If the
   * dropped tag was an area and the server's survivor is not (`winnerIsArea`), the first dropped change is
   * replaced by an update of `existingId` carrying `isArea: true` and the dropped tag's `areaOrder` (the
   * area flag ORs across the merge, AF7). Returns whether anything changed. Awaits persist so the
   * rewrite is durable before the caller resends. */
  async rewriteTag(localId: string, existingId: string, winnerIsArea = false): Promise<boolean> {
    let changed = false;
    const next: OutboxUnit[] = [];

    // What the dropped tag's own changes said, later wins per field (as `pending()` merges them).
    let dropped: Record<string, unknown> | null = null;
    for (const unit of this.list) {
      for (const change of unit.changes) {
        if (change.collection === 'tags' && change.id === localId) {
          dropped =
            change.op === 'create'
              ? { ...change.fields }
              : { ...(dropped ?? {}), ...change.fields };
        }
      }
    }
    let carryArea: WireChange | null =
      dropped?.isArea === true && !winnerIsArea
        ? {
            collection: 'tags',
            op: 'update',
            id: existingId,
            fields: {
              isArea: true,
              areaOrder: typeof dropped.areaOrder === 'string' ? dropped.areaOrder : ''
            }
          }
        : null;

    for (const unit of this.list) {
      const changes: WireChange[] = [];
      for (const change of unit.changes) {
        if (change.collection === 'tags' && change.id === localId) {
          // The create (and any update) for the conflicting local tag never landed on the server —
          // drop it entirely, carrying the area flag over to the survivor once.
          changed = true;
          if (carryArea) {
            changes.push(carryArea);
            carryArea = null;
          }
          continue;
        }

        let fields = change.fields;

        if ('tags' in fields && Array.isArray(fields.tags)) {
          const tags = fields.tags as string[];
          if (tags.includes(localId)) {
            const rewritten: string[] = [];
            for (const id of tags) {
              const mapped = id === localId ? existingId : id;
              if (!rewritten.includes(mapped)) {
                rewritten.push(mapped);
              }
            }
            changed = true;
            fields = { ...fields, tags: rewritten };
          }
        }

        if (change.collection === 'projects' && isKeyMap(fields.areaOrder)) {
          const areaOrder = fields.areaOrder;
          if (localId in areaOrder) {
            const { [localId]: moved, ...rest } = areaOrder;
            changed = true;
            fields = {
              ...fields,
              areaOrder: existingId in rest ? rest : { ...rest, [existingId]: moved }
            };
          }
        }

        changes.push(fields === change.fields ? change : { ...change, fields });
      }

      if (changes.length > 0) {
        next.push({ ...unit, changes });
      } else if (unit.changes.length > 0) {
        // The unit had changes but all of them were dropped above.
        changed = true;
      }
    }

    if (changed) {
      this.list = next;
      await this.persist();
    }
    return changed;
  }

  /** The merged view of every queued/in-flight change to `collection/id`, in seq order (later wins per
   * field) — SYNC_DESIGN §9's `pendingFields`. */
  pending(collection: Collection, id: string): PendingRecord | undefined {
    let found = false;
    let create = false;
    let fields: Record<string, unknown> = {};

    for (const unit of this.list) {
      for (const change of unit.changes) {
        if (change.collection !== collection || change.id !== id) continue;
        found = true;
        if (change.op === 'create') {
          create = true;
          fields = { ...change.fields };
        } else {
          fields = { ...fields, ...change.fields };
        }
      }
    }

    if (!found) return undefined;
    return { create, tombstone: isTombstoneFields(collection, fields), fields };
  }

  pendingKeys(): string[] {
    const keys = new Set<string>();
    for (const unit of this.list) {
      for (const change of unit.changes) {
        keys.add(keyOf(change.collection, change.id));
      }
    }
    return [...keys];
  }
}

export class QuarantineStore {
  constructor(
    private readonly store: KeyValueStore,
    private readonly userId: string
  ) {}

  private key(): string {
    return syncKey(this.userId, 'quarantine');
  }

  async list(): Promise<QuarantineEntry[]> {
    return (await this.store.get<QuarantineEntry[]>(this.key())) ?? [];
  }

  async add(unit: OutboxUnit, error: SyncError, now: Date): Promise<void> {
    const entries = await this.list();
    entries.push({ unit, error, quarantinedAt: now.toISOString() });
    await this.store.set(this.key(), entries);
  }

  /** For an outbox value that failed to load/migrate (`Outbox.open`'s `unmigratable`): quarantines the
   * raw value whole, wrapped so it still round-trips through the same list shape. */
  async addRaw(raw: unknown, error: SyncError, now: Date): Promise<void> {
    const entries = await this.list();
    entries.push({
      unit: {
        seq: -1,
        createdAt: now.toISOString(),
        actionType: 'UNMIGRATABLE_OUTBOX',
        changes: [],
        attempts: 0,
        lastError: error
      },
      error,
      quarantinedAt: now.toISOString()
    });
    // Stash the raw payload alongside, so nothing is lost even though it doesn't fit `OutboxUnit`.
    (entries[entries.length - 1] as QuarantineEntry & { raw?: unknown }).raw = raw;
    await this.store.set(this.key(), entries);
  }

  /** Removes one entry, matched first by the unit's `seq` (the common case — panel actions know the
   * unit, not its position); falls back to treating `indexOrSeq` as a list index so a caller iterating
   * `list()` by position (e.g. an unmigratable entry, whose synthetic unit has `seq: -1`) can still
   * remove it. */
  async remove(indexOrSeq: number): Promise<void> {
    const entries = await this.list();
    const bySeq = entries.findIndex(e => e.unit.seq === indexOrSeq);
    const removeAt = bySeq !== -1 ? bySeq : indexOrSeq;
    if (removeAt < 0 || removeAt >= entries.length) return;
    entries.splice(removeAt, 1);
    await this.store.set(this.key(), entries);
  }
}
