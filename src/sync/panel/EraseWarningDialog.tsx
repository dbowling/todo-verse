// No Ember original — new for Toverse's B6 (SYNC_DESIGN.md §13/D8: "'Log out and erase' ... warns first
// and offers Export" when the outbox or quarantine isn't empty). Shown from the dev menu (§16's "the owner
// will place them in the real UI later") as a `ModalDialog` body before actually erasing a user's whole
// `toverse.sync.v1.<userId>.*` namespace — an unrecoverable action once the server has no other copy of
// an unsent edit.

export interface EraseWarningDialogProps {
  outboxCount: number;
  quarantineCount: number;
  /** Downloads the outbox + quarantine as one JSON file. Doesn't close the dialog by itself — exporting
   * and then still canceling (to fix the connection and let the writes send normally) is a reasonable
   * thing to do. */
  onExport(): void;
  onCancel(): void;
  onErase(): void;
}

function pendingSummary(outboxCount: number, quarantineCount: number): string {
  const parts: string[] = [];
  if (outboxCount > 0) parts.push(`${outboxCount} unsent change${outboxCount === 1 ? '' : 's'}`);
  if (quarantineCount > 0) {
    parts.push(`${quarantineCount} failed change${quarantineCount === 1 ? '' : 's'}`);
  }
  return parts.join(' and ');
}

export function EraseWarningDialog({
  outboxCount,
  quarantineCount,
  onExport,
  onCancel,
  onErase
}: EraseWarningDialogProps) {
  return (
    <div className="c-erase-warning">
      <p className="c-erase-warning__message">
        You have {pendingSummary(outboxCount, quarantineCount)} that {"hasn't"} reached the server.
        Logging out and erasing removes them from this device for good — there is no other copy.
      </p>
      <div className="c-erase-warning__actions">
        <button type="button" className="c-sync-panel__button" onClick={onExport}>
          Export JSON
        </button>
        <button type="button" className="c-sync-panel__button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="c-sync-panel__button c-erase-warning__erase"
          onClick={onErase}
        >
          Erase anyway
        </button>
      </div>
    </div>
  );
}

export default EraseWarningDialog;
