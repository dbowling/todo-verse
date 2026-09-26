import { useState } from 'react';

// Shared between `SyncIssueDialog` (`src/components/SyncIssueDialog`) and `SyncPanel`'s Quarantined
// section: discarding a quarantined unit drops the user's own edit for good (SYNC_DESIGN.md §14.1), so it
// asks for confirmation first instead of acting on a single click.

export interface ConfirmDiscardButtonProps {
  onDiscard(): void;
  className?: string;
}

export function ConfirmDiscardButton({ onDiscard, className }: ConfirmDiscardButtonProps) {
  const [confirming, setConfirming] = useState(false);

  if (confirming) {
    return (
      <span className="c-sync-issue__confirm">
        <span className="c-sync-issue__confirm-text">Discard this edit? It can’t be undone.</span>
        <button type="button" className={className} onClick={onDiscard}>
          Yes, discard
        </button>
        <button type="button" className={className} onClick={() => setConfirming(false)}>
          Cancel
        </button>
      </span>
    );
  }

  return (
    <button type="button" className={className} onClick={() => setConfirming(true)}>
      Discard
    </button>
  );
}

export default ConfirmDiscardButton;
