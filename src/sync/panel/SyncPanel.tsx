import { useEffect, useRef } from 'react';
import clsx from 'clsx';
import { useThings } from '../../state';
import { useSyncSnapshot, useSyncActions } from '../status';
import { ConfirmDiscardButton } from './ConfirmDiscardButton';
import { formatFieldValue, formatWhen } from './format';
import { describeAction, describeChangedRecords } from './labels';
import { LogSection } from './LogSection';
import { RecentlyDeletedSection } from './RecentlyDeletedSection';
import { diffRecoverySlot } from './recoveryDiff';
import type { OutboxUnit, QuarantineEntry, RecoverySlot } from '../types';
import type { ThingsData } from '../../models/types';

const RECOVERY_REASON_LABELS: Record<RecoverySlot['reason'], string> = {
  'count-regressed': 'Records went missing from the server',
  'cursor-regressed': "The server's newest change went missing",
  manual: 'Manual snapshot'
};

function downloadJson(filename: string, value: unknown) {
  const json = JSON.stringify(value, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// The minimal sync panel (SYNC_DESIGN.md §14/§15, built in B5b step 7): Status, Waiting to upload and
// Quarantined. B7 adds Recovery, Recently deleted and Log (§14's full table) as further sections below
// the ones here — this file is laid out so those are additional `<section className="c-sync-panel__section">`
// blocks, not a restructure.
//
// Opened as a `ModalDialog` body via `useModal().openModal`, either from `DevMenu`'s "Sync panel" item
// (pocketbase mode) or from `SyncIssueDialog`'s "Open sync panel" link — the latter passes `highlightSeq`
// so the matching row is scrolled to and briefly highlighted.

export interface SyncPanelProps {
  /** An outbox/quarantine unit's `seq` to scroll to and highlight (SYNC_DESIGN.md §14.1's "Open sync
   * panel" action). Undefined when opened directly (DevMenu), which highlights nothing. */
  highlightSeq?: number;
}

function unitRecordsSummary(unit: OutboxUnit, data: ThingsData): string {
  return describeChangedRecords(unit.changes, data);
}

/** The action's readable label, with the raw `actionType` kept behind a `<details>` disclosure for
 * debugging (B7.1) — never lost, just not the first thing you read. */
function ActionLabel({ actionType }: { actionType: string }) {
  return (
    <span className="c-sync-panel__item-title">
      {describeAction(actionType)}
      <details className="c-sync-panel__item-raw">
        <summary>Details</summary>
        <code>{actionType}</code>
      </details>
    </span>
  );
}

function unitFieldsSummary(unit: OutboxUnit): string {
  const keys = [...new Set(unit.changes.flatMap(change => Object.keys(change.fields)))];
  return keys.join(', ') || '—';
}

export function SyncPanel({ highlightSeq }: SyncPanelProps) {
  const snapshot = useSyncSnapshot();
  const actions = useSyncActions();
  const { data } = useThings();
  const highlightRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (highlightSeq !== undefined) {
      highlightRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [highlightSeq]);

  if (!snapshot) {
    return <p className="c-sync-panel__empty">Not connected to sync (local mode).</p>;
  }

  const { status, outbox, inFlightSeqs, quarantine, recovery, log } = snapshot;

  function exportEntry(entry: QuarantineEntry) {
    downloadJson(`sync-quarantine-${entry.unit.seq}.json`, entry);
  }

  return (
    <div className="c-sync-panel">
      <section className="c-sync-panel__section" data-test-sync-panel-status>
        <h3 className="c-sync-panel__title">Status</h3>
        <dl className="c-sync-panel__status">
          <div className="c-sync-panel__status-row">
            <dt>Phase</dt>
            <dd>{status.phase}</dd>
          </div>
          <div className="c-sync-panel__status-row">
            <dt>Last synced</dt>
            <dd>{status.lastSyncedAt ? formatWhen(status.lastSyncedAt).relative : 'never'}</dd>
          </div>
          <div className="c-sync-panel__status-row">
            <dt>Next retry</dt>
            <dd>{status.nextRetryAt ? formatWhen(status.nextRetryAt).relative : '—'}</dd>
          </div>
          <div className="c-sync-panel__status-row">
            <dt>Last error</dt>
            <dd>
              {status.lastError ? `${status.lastError.kind}: ${status.lastError.message}` : '—'}
            </dd>
          </div>
        </dl>
      </section>

      <section className="c-sync-panel__section" data-test-sync-panel-outbox>
        <div className="c-sync-panel__section-header">
          <h3 className="c-sync-panel__title">Waiting to upload ({outbox.length})</h3>
          <button type="button" className="c-sync-panel__button" onClick={() => actions.retryNow()}>
            Retry now
          </button>
        </div>

        {outbox.length === 0 ? (
          <p className="c-sync-panel__empty">Nothing queued.</p>
        ) : (
          <ul className="c-sync-panel__list">
            {outbox.map(unit => (
              <li
                key={unit.seq}
                ref={unit.seq === highlightSeq ? highlightRef : undefined}
                className={clsx(
                  'c-sync-panel__item',
                  unit.seq === highlightSeq && 'is-highlighted'
                )}
              >
                <div className="c-sync-panel__item-row">
                  <ActionLabel actionType={unit.actionType} />
                  <span className="c-sync-panel__item-meta">
                    {formatWhen(unit.createdAt).relative}
                  </span>
                  <span className="c-sync-panel__item-meta">
                    {inFlightSeqs.includes(unit.seq) ? 'in flight' : 'queued'}
                  </span>
                  <span className="c-sync-panel__item-meta">attempts: {unit.attempts}</span>
                </div>
                <div className="c-sync-panel__item-detail">{unitRecordsSummary(unit, data)}</div>
                <div className="c-sync-panel__item-detail">{unitFieldsSummary(unit)}</div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="c-sync-panel__section" data-test-sync-panel-quarantine>
        <h3 className="c-sync-panel__title">Quarantined ({quarantine.length})</h3>

        {quarantine.length === 0 ? (
          <p className="c-sync-panel__empty">Nothing quarantined.</p>
        ) : (
          <ul className="c-sync-panel__list">
            {quarantine.map(entry => {
              // B7.4: an outbox that failed to load/migrate is quarantined whole as a synthetic `seq: -1`
              // entry with no `changes` to summarize (`outbox.ts`'s `QuarantineStore.addRaw`, SYNC_DESIGN
              // §16's B5a note) — there's nothing to retry (it was never a real record write), only export
              // (the raw value travels with the entry, see `addRaw`) and discard.
              const isUnmigratable = entry.unit.seq === -1;
              return (
                <li
                  key={
                    entry.unit.seq === -1 ? `unmigratable-${entry.quarantinedAt}` : entry.unit.seq
                  }
                  ref={entry.unit.seq === highlightSeq ? highlightRef : undefined}
                  className={clsx(
                    'c-sync-panel__item',
                    entry.unit.seq === highlightSeq && 'is-highlighted'
                  )}
                >
                  <div className="c-sync-panel__item-row">
                    <ActionLabel actionType={entry.unit.actionType} />
                    <span className="c-sync-panel__item-meta">
                      {unitRecordsSummary(entry.unit, data)}
                    </span>
                  </div>
                  <div className="c-sync-panel__item-detail">
                    {entry.error.kind}
                    {entry.error.status ? ` · status ${entry.error.status}` : ''}
                    {entry.error.code ? ` · ${entry.error.code}` : ''} — {entry.error.message}
                  </div>
                  {isUnmigratable ? (
                    <p className="c-sync-panel__item-detail">
                      Some saved but unsent changes couldn&rsquo;t be read back — they&rsquo;re
                      preserved as-is in the export below, but can&rsquo;t be retried automatically.
                    </p>
                  ) : (
                    <div className="c-sync-panel__item-detail">
                      {entry.unit.changes
                        .flatMap(c => Object.entries(c.fields))
                        .map(([key, value]) => `${key}: ${formatFieldValue(value)}`)
                        .join(', ') || '—'}
                    </div>
                  )}
                  <div className="c-sync-panel__item-actions">
                    {!isUnmigratable && (
                      <button
                        type="button"
                        className="c-sync-panel__button"
                        onClick={() => actions.retryQuarantined(entry.unit.seq)}
                      >
                        Retry
                      </button>
                    )}
                    <ConfirmDiscardButton
                      className="c-sync-panel__button"
                      onDiscard={() => actions.discardQuarantined(entry.unit.seq)}
                    />
                    <button
                      type="button"
                      className="c-sync-panel__button"
                      onClick={() => exportEntry(entry)}
                    >
                      Export JSON
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <RecentlyDeletedSection />

      <section className="c-sync-panel__section" data-test-sync-panel-recovery>
        <h3 className="c-sync-panel__title">Recovery ({recovery.length})</h3>

        {recovery.length === 0 ? (
          <p className="c-sync-panel__empty">No recovery slots.</p>
        ) : (
          <ul className="c-sync-panel__list">
            {recovery.map(slot => {
              const diff = diffRecoverySlot(slot, data);
              return (
                <li key={slot.id} className="c-sync-panel__item">
                  <div className="c-sync-panel__item-row">
                    <span className="c-sync-panel__item-title">
                      {RECOVERY_REASON_LABELS[slot.reason]}
                    </span>
                    <span className="c-sync-panel__item-meta">
                      {formatWhen(slot.createdAt).relative}
                    </span>
                  </div>
                  <div className="c-sync-panel__slot-counts">
                    {(['tasks', 'projects', 'tags'] as const).map(collection => (
                      <span key={collection}>
                        {collection}: server {slot.serverCounts[collection]}, known{' '}
                        {slot.knownCounts[collection]}
                      </span>
                    ))}
                  </div>

                  {diff.length === 0 ? (
                    <p className="c-sync-panel__item-detail">
                      Nothing in this slot is missing or differs from the current data.
                    </p>
                  ) : (
                    <ul className="c-sync-panel__diff-list">
                      {diff.map(entry => (
                        <li key={`${entry.collection}/${entry.id}`}>
                          {entry.name}
                          {entry.status === 'missing'
                            ? ' — missing from the current data'
                            : ` — differs (${entry.differingFields?.join(', ')})`}
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="c-sync-panel__item-actions">
                    <button
                      type="button"
                      className="c-sync-panel__button"
                      onClick={() => downloadJson(`sync-recovery-${slot.id}.json`, slot)}
                    >
                      Export JSON
                    </button>
                    <ConfirmDiscardButton
                      className="c-sync-panel__button"
                      onDiscard={() => actions.discardRecoverySlot(slot.id)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <LogSection log={log} />
    </div>
  );
}

export default SyncPanel;
