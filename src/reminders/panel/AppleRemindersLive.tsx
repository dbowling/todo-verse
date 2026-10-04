import { useMemo } from 'react';
import { useThings } from '../../state/hooks';
import { useReminders } from '../status';
import { AppleRemindersSection } from './AppleRemindersSection';
import type { ProjectOption } from './viewModel';

// The live Settings → Apple Reminders section (roadmap R6): `AppleRemindersSection` fed by the bridge through
// `useReminders()` instead of by a story's sample data or `useAppleRemindersMockup`. Mounted by
// `SettingsLive` only when the `integration.appleReminders` flag is on.

export function AppleRemindersLive() {
  const { view, callbacks, ready } = useReminders();
  const { data } = useThings();
  const projects = useMemo<ProjectOption[]>(
    () =>
      data.projects
        .filter(project => !project.isDeleted)
        .map(project => ({ id: project.id, name: project.name })),
    [data.projects]
  );

  if (!ready) return null;
  return <AppleRemindersSection view={view} projects={projects} {...callbacks} />;
}

export default AppleRemindersLive;
