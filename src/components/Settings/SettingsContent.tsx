import { useFlag } from '../../flags/useFlag';
import { usePreferences } from '../../state';
import { AreasSettingsLive } from './AreasSettingsLive';
import { AccountSettingsLive } from './AccountSettingsLive';
import { GeneralSettings } from './GeneralSettings';
import { SettingsScreen } from './SettingsScreen';
import { UrgencyWindowPicker } from './UrgencyWindowPicker';
import { WaysOfWorkingLive } from './WaysOfWorkingLive';

// The app's Settings content (PREFERENCES.md §3.1, PR6). General's Week starts on is live (P3): it reads and
// writes `usePreferences()`, so it syncs, works offline and survives closing the dialog. So does the Matrix
// card's Urgent means picker (P4): the matrix reads the same `urgencyWindow`. Account is live too (P5).

export function SettingsContent() {
  const { weekStartsOn, urgencyWindow, setPreferences } = usePreferences();
  const areasOn = useFlag('area.focus');

  return (
    <SettingsScreen
      initialSectionId="general"
      // PR6: General, Areas, Ways of working, Account. Areas (AF5) is second, and only while `area.focus` is on.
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
        ...(areasOn ? [{ id: 'areas', label: 'Areas', content: <AreasSettingsLive /> }] : []),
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
          content: <AccountSettingsLive />
        }
      ]}
    />
  );
}

export default SettingsContent;
