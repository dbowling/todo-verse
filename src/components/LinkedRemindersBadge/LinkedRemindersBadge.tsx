import { useFlag } from '../../flags/useFlag';
import { RemindersBadge } from '../../reminders/panel/RemindersBadge';
import { useReminders } from '../../reminders/status';

// Roadmap R7 (REMINDERS_SYNC.md §9.2): the per-task Reminders badge on a to-do's row (`TaskInfo`) and in its
// editor (`TaskForm`). Renders nothing unless the `integration.appleReminders` flag is on AND the bridge has an
// active link for this task, so a flag-off or unlinked row is exactly the row it always was. Its action is
// `openReminder(taskId)`, which opens the linked reminder (the adapter falls back to activating the Reminders
// app when the deep link fails, §6.2).

export interface LinkedRemindersBadgeProps {
  taskId: string;
  /** The editor spells the action out next to the glyph; the row shows the glyph alone. */
  showLabel?: boolean;
}

export function LinkedRemindersBadge({ taskId, showLabel = false }: LinkedRemindersBadgeProps) {
  const enabled = useFlag('integration.appleReminders');
  const { linkedTaskIds, openReminder, view } = useReminders();

  if (!enabled || !linkedTaskIds.has(taskId)) {
    return null;
  }

  return (
    <RemindersBadge
      className="c-item__reminders"
      showLabel={showLabel}
      muted={view.status === 'paused' || view.status === 'revoked'}
      onOpen={() => openReminder(taskId)}
    />
  );
}

export default LinkedRemindersBadge;
