import { useFlag } from '../../flags/useFlag';
import { AppleRemindersLive } from '../../reminders/panel/AppleRemindersLive';
import { SettingsScreen, type SettingsSection } from './SettingsScreen';
import { WaysOfWorkingLive } from './WaysOfWorkingLive';

// The live Settings screen (`AppContainer` opens it from the sidebar gear): "Ways of working" always, and
// "Apple Reminders" while its flag is on (REMINDERS_SYNC.md §9.1: turning the card on reveals the section in the
// left nav). Reading the flag here, not when the modal opens, means switching the card on in "Ways of working"
// reveals the section at once. `SettingsScreen` shows its section nav by itself once there are two sections.

export function SettingsLive() {
  const remindersOn = useFlag('integration.appleReminders');

  const sections: SettingsSection[] = [
    { id: 'ways-of-working', label: 'Ways of working', content: <WaysOfWorkingLive /> }
  ];
  if (remindersOn) {
    sections.push({
      id: 'apple-reminders',
      label: 'Apple Reminders',
      content: <AppleRemindersLive />
    });
  }

  return <SettingsScreen sections={sections} />;
}

export default SettingsLive;
