// The "Account" Settings section (PREFERENCES.md §3.1, roadmap P1). Callbacks only in P1; P5 wires the
// real actions (and the unsent-changes warning on "Log out and erase").

export interface AccountSettingsProps {
  /** `local` (`VITE_SYNC=local`) has no account, so only Export shows. */
  mode: 'pocketbase' | 'local';
  onLogout(): void;
  onLogoutAndErase(): void;
  onExport(): void;
}

export function AccountSettings({
  mode,
  onLogout,
  onLogoutAndErase,
  onExport
}: AccountSettingsProps) {
  return (
    <section className="c-account-settings">
      <div className="c-account-settings__actions">
        {mode === 'pocketbase' && (
          <>
            <button type="button" className="c-settings__button" onClick={onLogout}>
              Log out
            </button>
            <button
              type="button"
              className="c-settings__button c-settings__button--danger"
              onClick={onLogoutAndErase}
            >
              Log out and erase
            </button>
          </>
        )}
        <button type="button" className="c-settings__button" onClick={onExport}>
          Export my data
        </button>
      </div>
    </section>
  );
}

export default AccountSettings;
