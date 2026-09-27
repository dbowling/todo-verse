import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { sampleData } from '../fixtures/sampleData';
import { useModal, useThings } from '../state';
import type { ThingsData } from '../models/types';
import { FeatureFlagsPanel } from '../flags/panel/FeatureFlagsPanel';
import { downloadJson } from '../sync/panel/download';
import { EraseWarningDialog } from '../sync/panel/EraseWarningDialog';
import { SyncPanel } from '../sync/panel/SyncPanel';
import { useSyncActions, useSyncSnapshot } from '../sync/status';
import { buildSnapshotJson, parseSnapshotJson } from './transfer';

export interface DevMenuProps {
  /** §5: which root rendered this — `PersistedApp` (local mode, W1) or `SyncedApp` (PocketBase mode, B5b).
   * Picks which items show: local mode keeps Reset/Import (there's no server to reconcile with);
   * PocketBase mode drops both (a local `replaceAll` would just get overwritten by the next resync), keeps
   * Export JSON, and adds a "Sync panel" link (§16 step 7, `SyncPanel`) that local mode omits since there's
   * no engine to show. Defaults to `'local'` so every existing call site (only `PersistedApp`, today) keeps
   * working unchanged. */
  mode?: 'local' | 'pocketbase';
  /** Local mode only: `sync.replaceAll` is a remote-origin action (DATA_MODEL.md §6 "Echo prevention"), so
   * it never fires `onLocalChange` — this is how reset/import get saved to storage anyway. Omitted (and
   * unused) in PocketBase mode, which has no Reset/Import items to call it from. */
  onReplaceAll?(data: ThingsData): void;
}

/** Dev-only corner tool (roadmap W1/B5b/B5b.7) for iterating on UI/schema in the browser: in local mode,
 * reset to the fixtures or export/import a full snapshot as JSON; in PocketBase mode, export the current
 * data as JSON and open the `SyncPanel`. Rendered only from `PersistedApp`/`SyncedApp`
 * (`import.meta.env.DEV` guarded there), so it never appears in a production build, and never in
 * Storybook, which renders stories directly against `ThingsProvider` and never imports either root. */
export function DevMenu({ mode = 'local', onReplaceAll }: DevMenuProps) {
  const { data, sync } = useThings();
  const { openModal, closeModal } = useModal();
  const syncActions = useSyncActions();
  const syncSnapshot = useSyncSnapshot();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleOpenSyncPanel = () => {
    openModal({ title: 'Sync', body: <SyncPanel /> });
    setOpen(false);
  };

  // F3 (FEATURE_FLAGS.md FF4): both modes get this — local mode still has the dev override tier (code
  // default + dev, per FEATURE_FLAGS.md §3), it just never has a system/user tier to show alongside it.
  const handleOpenFeatureFlagsPanel = () => {
    openModal({ title: 'Feature flags', body: <FeatureFlagsPanel /> });
    setOpen(false);
  };

  const handleLogout = () => {
    setOpen(false);
    void syncActions.logout();
  };

  // B6.3 / SYNC_DESIGN.md §13/D8: warns first — with an Export JSON escape hatch — when there's anything
  // unsent or failed that erasing would lose for good; erases straight away otherwise.
  const handleLogoutAndErase = () => {
    setOpen(false);
    const outboxCount = syncSnapshot?.outbox.length ?? 0;
    const quarantineCount = syncSnapshot?.quarantine.length ?? 0;
    if (outboxCount === 0 && quarantineCount === 0) {
      void syncActions.logoutAndErase();
      return;
    }
    openModal({
      title: 'Log out and erase',
      body: (
        <EraseWarningDialog
          outboxCount={outboxCount}
          quarantineCount={quarantineCount}
          onExport={() =>
            downloadJson(`toverse-unsent-${new Date().toISOString().slice(0, 10)}.json`, {
              outbox: syncSnapshot?.outbox ?? [],
              quarantine: syncSnapshot?.quarantine ?? []
            })
          }
          onCancel={closeModal}
          onErase={() => {
            closeModal();
            void syncActions.logoutAndErase();
          }}
        />
      )
    });
  };

  const handleReset = () => {
    if (!window.confirm('Reset to sample data? This replaces everything currently stored.')) return;
    sync.replaceAll(sampleData);
    onReplaceAll?.(sampleData);
    setError(null);
    setOpen(false);
  };

  const handleExport = () => {
    const json = buildSnapshotJson(data);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `toverse-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setOpen(false);
  };

  const handleImportClick = () => fileInputRef.current?.click();

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!window.confirm(`Import "${file.name}"? This replaces everything currently stored.`))
      return;

    try {
      const imported = parseSnapshotJson(await file.text());
      sync.replaceAll(imported);
      onReplaceAll?.(imported);
      setError(null);
      setOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not read that file.';
      console.warn('[persistence] failed to import snapshot', err);
      setError(message);
    }
  };

  return (
    <div className="c-dev-menu">
      <button
        type="button"
        className="c-dev-menu__toggle"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        aria-label="Developer menu"
        title="Developer menu (dev build only)"
      >
        DEV
      </button>
      {open && (
        <div className="c-dev-menu__panel">
          {mode === 'local' && (
            <button type="button" className="c-dev-menu__action" onClick={handleReset}>
              Reset to sample data
            </button>
          )}
          <button type="button" className="c-dev-menu__action" onClick={handleExport}>
            Export JSON
          </button>
          <button
            type="button"
            className="c-dev-menu__action"
            onClick={handleOpenFeatureFlagsPanel}
          >
            Feature flags
          </button>
          {mode === 'pocketbase' && (
            <button type="button" className="c-dev-menu__action" onClick={handleOpenSyncPanel}>
              Sync panel
            </button>
          )}
          {mode === 'pocketbase' && (
            <button type="button" className="c-dev-menu__action" onClick={handleLogout}>
              Log out
            </button>
          )}
          {mode === 'pocketbase' && (
            <button type="button" className="c-dev-menu__action" onClick={handleLogoutAndErase}>
              Log out and erase
            </button>
          )}
          {mode === 'local' && (
            <button type="button" className="c-dev-menu__action" onClick={handleImportClick}>
              Import JSON
            </button>
          )}
          {error && <p className="c-dev-menu__error">{error}</p>}
          {mode === 'local' && (
            <input
              ref={fileInputRef}
              className="c-dev-menu__file-input"
              type="file"
              accept="application/json"
              onChange={event => void handleFileChange(event)}
            />
          )}
        </div>
      )}
    </div>
  );
}
