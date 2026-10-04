import { usePreferences } from '../../state';
import { AccountSettings } from './AccountSettings';
import { GeneralSettings } from './GeneralSettings';
import { SettingsScreen } from './SettingsScreen';
import { UrgencyWindowPicker } from './UrgencyWindowPicker';
import { WaysOfWorkingLive } from './WaysOfWorkingLive';

// The app's Settings content (PREFERENCES.md §3.1, PR6). General's Week starts on is live (P3): it reads and
// writes `usePreferences()`, so it syncs, works offline and survives closing the dialog. So does the Matrix
// card's Urgent means picker (P4): the matrix reads the same `urgencyWindow`. P5 wires Account's callbacks to the real sync actions.

export function SettingsContent() {
  const { weekStartsOn, urgencyWindow, setPreferences } = usePreferences();
  const mode = import.meta.env.VITE_SYNC === 'local' ? 'local' : 'pocketbase';

  return (
    <SettingsScreen
      initialSectionId="general"
      // PR6: General, Areas, Ways of working, Account. AF5 inserts Areas second.
      sections={[
        {
          id: 'general',
          label: 'General',
          content: (
            <GeneralSettings
              weekStartsOn={weekStartsOn}
              onChangeWeekStartsOn={day => setPreferences({ weekStartsOn: day })}
            />
          )
        },
        {
          id: 'ways-of-working',
          label: 'Ways of working',
          content: (
            <WaysOfWorkingLive
              settings={{
                'view.eisenhower': (
                  <UrgencyWindowPicker
                    value={urgencyWindow}
                    onChange={window => setPreferences({ urgencyWindow: window })}
                  />
                )
              }}
            />
          )
        },
        {
          id: 'account',
          label: 'Account',
          content: (
            // P1: no-ops. P5 wires the real log out, log out and erase, and export.
            <AccountSettings
              mode={mode}
              onLogout={() => {}}
              onLogoutAndErase={() => {}}
              onExport={() => {}}
            />
          )
        }
      ]}
    />
  );
}

export default SettingsContent;
