// Fixture builders for stories/tests that need `OutboxUnit`/`QuarantineEntry` shapes without a real
// engine (SYNC_DESIGN.md §7, §11) — paired with `createFakeSyncEngine` (`fakeEngine.ts`).

import type { Collection, OutboxUnit, QuarantineEntry, SyncError, WireChange } from '../types';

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
