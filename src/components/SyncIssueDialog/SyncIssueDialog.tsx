import { useModal, useThings } from '../../state';
import { useRecordSyncIssues, useSyncActions } from '../../sync/status';
import { ConfirmDiscardButton } from '../../sync/panel/ConfirmDiscardButton';
import { changesFor, formatFieldValue, formatWhen } from '../../sync/panel/format';
import { describeAction, recordName } from '../../sync/panel/labels';
import { SyncPanel } from '../../sync/panel/SyncPanel';
import type { Collection } from '../../sync/types';

// New for Toverse (SYNC_DESIGN.md §14.1, D16) — no Ember original. Rendered as a `ModalDialog`'s `body`
// via `useModal().openModal` from `SyncIssueIndicator`; the dialog's title and its "Cancel"/close button
// come from `ModalDialog` itself (through `openModal`'s `title`), so this component only renders the body.
//
// Reads `useRecordSyncIssues` live (rather than taking a snapshot of entries as a prop) so the list
// updates in place if Retry or another device's fix resolves an entry while the dialog is open.

export interface SyncIssueDialogProps {
  collection: Collection;
  id: string;
}

export function SyncIssueDialog({ collection, id }: SyncIssueDialogProps) {
  const entries = useRecordSyncIssues(collection, id);
  const { openModal } = useModal();
  const { data } = useThings();
  const actions = useSyncActions();
  const name = recordName(collection, id, data);

  function openSyncPanel(seq: number) {
    // "closes the dialog and opens the panel scrolled to/highlighting that unit" (§14.1): there's only
    // ever one modal open at a time (`useModal`'s `Modal | null`), so opening the panel here replaces this
    // dialog outright rather than needing an explicit close first.
    openModal({ title: 'Sync', body: <SyncPanel highlightSeq={seq} /> });
  }

  if (entries.length === 0) {
    return <p className="c-sync-issue-dialog__empty">No sync issues remain for this item.</p>;
  }

  return (
    <div className="c-sync-issue-dialog">
      <p className="c-sync-issue-dialog__subject">{name}</p>
      {entries.map(entry => {
        const { unit, error, quarantinedAt } = entry;
        const when = formatWhen(quarantinedAt);
        const fields = changesFor(unit.changes, collection, id).flatMap(change =>
          Object.entries(change.fields)
        );

        return (
          <div key={unit.seq} className="c-sync-issue-dialog__entry">
            <div className="c-sync-issue-dialog__row">
              <span className="c-sync-issue-dialog__label">Action</span>
              <span>
                {describeAction(unit.actionType)}
                <details className="c-sync-issue-dialog__raw">
                  <summary>Details</summary>
                  <code>{unit.actionType}</code>
                </details>
              </span>
            </div>

            <div className="c-sync-issue-dialog__row">
              <span className="c-sync-issue-dialog__label">Queued</span>
              <span title={when.absolute}>
                {when.relative} ({when.absolute})
              </span>
            </div>

            <div className="c-sync-issue-dialog__row">
              <span className="c-sync-issue-dialog__label">Error</span>
              <span>
                {error.kind}
                {error.status ? ` · status ${error.status}` : ''}
                {error.code ? ` · ${error.code}` : ''}
                {error.field ? ` · field "${error.field}"` : ''}
              </span>
            </div>

            <div className="c-sync-issue-dialog__row">
              <span className="c-sync-issue-dialog__label">Message</span>
              <span>{error.message}</span>
            </div>

            {fields.length > 0 && (
              <div className="c-sync-issue-dialog__fields">
                <span className="c-sync-issue-dialog__label">Fields it tried to send</span>
                <dl>
                  {fields.map(([key, value]) => (
                    <div key={key} className="c-sync-issue-dialog__field">
                      <dt>{key}</dt>
                      <dd>{formatFieldValue(value)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="c-sync-issue-dialog__actions">
              <button
                type="button"
                className="c-sync-issue-dialog__button"
                onClick={() => actions.retryQuarantined(unit.seq)}
              >
                Retry
              </button>
              <ConfirmDiscardButton
                className="c-sync-issue-dialog__button"
                onDiscard={() => actions.discardQuarantined(unit.seq)}
              />
              <button
                type="button"
                className="c-sync-issue-dialog__button"
                onClick={() => openSyncPanel(unit.seq)}
              >
                Open sync panel
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default SyncIssueDialog;
