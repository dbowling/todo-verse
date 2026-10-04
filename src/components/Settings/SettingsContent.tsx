import { useState } from 'react';
import { AccountSettings } from './AccountSettings';
import { GeneralSettings } from './GeneralSettings';
import { SettingsScreen } from './SettingsScreen';
import { UrgencyWindowPicker, type UrgencyWindowValue } from './UrgencyWindowPicker';
import { WaysOfWorkingLive } from './WaysOfWorkingLive';

// P1 mockup of the app's Settings content (PREFERENCES.md §3.1, PR6): General's and the urgency picker's
// values live in local React state here, so they reset when the dialog closes. P3 replaces that state
// with `usePreferences()`; P5 wires Account's callbacks to the real sync actions.

export function SettingsContent() {
  const [weekStartsOn, setWeekStartsOn] = useState(1);
  const [urgencyWindow, setUrgencyWindow] = useState<UrgencyWindowValue>(1);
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
            <GeneralSettings weekStartsOn={weekStartsOn} onChangeWeekStartsOn={setWeekStartsOn} />
          )
        },
        {
          id: 'ways-of-working',
          label: 'Ways of working',
          content: (
            <WaysOfWorkingLive
              settings={{
                'view.eisenhower': (
                  <UrgencyWindowPicker value={urgencyWindow} onChange={setUrgencyWindow} />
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
