import { useModal } from '../../state';
import { useSyncActions, useSyncSnapshot } from '../../sync/status';
import { SyncPanel } from '../../sync/panel/SyncPanel';

// SYNC_DESIGN.md §10.3 step 4 / B7.2 — no Ember original, new for Toverse. A rollback (the server going
// backwards — a restored backup, or `mise run reset` in dev) is detected and recovered from automatically
// (§10.3 steps 1–3); this banner is the *notice*, so the person isn't left wondering why their data
// changed. Shown once per slot (dismissal is persisted, `SyncEngine.dismissRecoveryBanner`) — a slot the
// engine created for a `'manual'` reason (there is none yet; reserved for a future manual snapshot) never
// gets a banner, since nothing surprising happened.
//
// Rendered only in PocketBase mode (`SyncedApp`), where there's a `SyncContext` to read from — it renders
// nothing outside one, and nothing once every slot's banner has been dismissed.

export function RollbackBanner() {
  const snapshot = useSyncSnapshot();
  const actions = useSyncActions();
  const { openModal } = useModal();

  if (!snapshot) return null;

  const slot = snapshot.recovery.find(
    s => !s.bannerDismissed && (s.reason === 'count-regressed' || s.reason === 'cursor-regressed')
  );
  if (!slot) return null;

  return (
    <div className="c-rollback-banner" role="status">
      <span>
        The server appears to have gone back in time — your data was recovered. Anything from before
        that isn't on the server now is saved in the sync panel's Recovery section.
      </span>
      <button
        type="button"
        className="c-rollback-banner__link"
        onClick={() => openModal({ title: 'Sync', body: <SyncPanel /> })}
      >
        View Recovery
      </button>
      <button
        type="button"
        className="c-rollback-banner__dismiss"
        aria-label="Dismiss"
        onClick={() => actions.dismissRecoveryBanner(slot.id)}
      >
        Dismiss
      </button>
    </div>
  );
}

export default RollbackBanner;
