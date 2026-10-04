import { downloadSnapshot } from '../../persistence/exportSnapshot';
import { useThings } from '../../state';
import { useAccountActions } from '../../sync/panel/useAccountActions';
import { AccountSettings } from './AccountSettings';

// Settings → Account wired to the real actions (PREFERENCES.md PR4, roadmap P5): Log out and Log out and
// erase go through `useAccountActions` (shared logic, including the unsent-changes warning), Export my
// data through `downloadSnapshot`, the same function as the dev menu's Export JSON.

export interface AccountSettingsLiveProps {
  /** Defaults to `local` when `VITE_SYNC=local`, else `pocketbase`. Stories override it. */
  mode?: 'pocketbase' | 'local';
}

export function AccountSettingsLive({
  mode = import.meta.env.VITE_SYNC === 'local' ? 'local' : 'pocketbase'
}: AccountSettingsLiveProps) {
  const { data } = useThings();
  const { logout, logoutAndErase } = useAccountActions();

  return (
    <AccountSettings
      mode={mode}
      onLogout={logout}
      onLogoutAndErase={logoutAndErase}
      onExport={() => downloadSnapshot(data)}
    />
  );
}

export default AccountSettingsLive;
