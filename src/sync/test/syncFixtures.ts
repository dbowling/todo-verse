// Fixture builders for stories/tests that need `OutboxUnit`/`QuarantineEntry` shapes without a real
// engine (SYNC_DESIGN.md §7, §11) — paired with `createFakeSyncEngine` (`fakeEngine.ts`).

import type {
  Collection,
  OutboxUnit,
  QuarantineEntry,
  RecentlyDeletedEntry,
  RecoverySlot,
  SyncError,
  WireChange
} from '../types';
import type { SyncLogEntry } from '../engine';
import type { ThingsData } from '../../models/types';
import { EMPTY_USER_SETTINGS } from '../../models/preferences';

const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS };

let seq = 1;

export function makeWireChange(
  collection: Collection,
  id: string,
  fields: Record<string, unknown>,
  op: 'create' | 'update' = 'update'
): WireChange {
  return { collection, op, id, fields };
}

export function makeOutboxUnit(overrides: Partial<OutboxUnit> = {}): OutboxUnit {
  return {
    seq: overrides.seq ?? seq++,
    createdAt: overrides.createdAt ?? new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    actionType: overrides.actionType ?? 'UPDATE_TASK',
    changes: overrides.changes ?? [makeWireChange('tasks', 'tsktaxdocs00000', { name: 'Renamed' })],
    attempts: overrides.attempts ?? 0,
    lastError: overrides.lastError
  };
}

export function makeSyncError(overrides: Partial<SyncError> = {}): SyncError {
  return {
    kind: overrides.kind ?? 'permanent',
    status: overrides.status ?? 400,
    code: overrides.code ?? 'validation_not_unique',
    message: overrides.message ?? 'Failed to update record.',
    field: overrides.field
  };
}

export function makeQuarantineEntry(overrides: Partial<QuarantineEntry> = {}): QuarantineEntry {
  return {
    unit: overrides.unit ?? makeOutboxUnit(),
    error: overrides.error ?? makeSyncError(),
    quarantinedAt: overrides.quarantinedAt ?? new Date(Date.now() - 2 * 60 * 1000).toISOString()
  };
}

let slotSeq = 1;

export function makeRecoverySlot(overrides: Partial<RecoverySlot> = {}): RecoverySlot {
  return {
    id: overrides.id ?? `slot${slotSeq++}`,
    createdAt: overrides.createdAt ?? new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    reason: overrides.reason ?? 'count-regressed',
    data: overrides.data ?? EMPTY_DATA,
    outbox: overrides.outbox ?? [],
    serverCounts: overrides.serverCounts ?? { tasks: 3, projects: 1, tags: 2 },
    knownCounts: overrides.knownCounts ?? { tasks: 5, projects: 2, tags: 2 },
    bannerDismissed: overrides.bannerDismissed
  };
}

export function makeLogEntries(count = 3): SyncLogEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    at: new Date(Date.now() - (count - i) * 60 * 1000).toISOString(),
    message: `phase -> ${i % 2 === 0 ? 'flushing' : 'idle'}`
  }));
}

export function makeRecentlyDeletedEntry(
  overrides: Partial<RecentlyDeletedEntry> = {}
): RecentlyDeletedEntry {
  return {
    collection: overrides.collection ?? 'tasks',
    id: overrides.id ?? 'tsktaxdocs00000',
    name: overrides.name ?? 'Renamed task',
    when: overrides.when ?? new Date(Date.now() - 15 * 60 * 1000).toISOString(),
    projectId: overrides.projectId
  };
}
