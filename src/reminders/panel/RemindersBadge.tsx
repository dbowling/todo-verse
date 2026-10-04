import clsx from 'clsx';

// The per-task Reminders badge (roadmap R5, REMINDERS_SYNC.md §9.2): a small Reminders glyph on a linked to-do's
// row and in its editor, with an **Open in Reminders** action. "The only trace of the bridge in the everyday UI."
// Props only: R7 drops it into `ItemsTask` and the editor and passes `onOpen={() => adapter.open(link.reminderId)}`.

export interface RemindersBadgeProps {
  /** Opens the linked reminder in the Reminders app. Without it the badge is a plain, non-interactive glyph. */
  onOpen?(): void;
  /** Shows "Open in Reminders" next to the glyph (the editor); the row shows the glyph alone. */
  showLabel?: boolean;
  /** The bridge is paused or can't reach Reminders: the badge dims, the action still works. */
  muted?: boolean;
  className?: string;
}

const LABEL = 'Open in Reminders';

/** A checklist-in-a-circle glyph, drawn inline so it needs no icon-set entry. */
function RemindersGlyph() {
  return (
    <svg
      className="c-reminders-badge__glyph"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="8" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="5.2" cy="5.6" r="0.9" fill="currentColor" />
      <circle cx="5.2" cy="8" r="0.9" fill="currentColor" />
      <circle cx="5.2" cy="10.4" r="0.9" fill="currentColor" />
      <path
        d="M7.4 5.6h3.6M7.4 8h3.6M7.4 10.4h3.6"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function RemindersBadge({
  onOpen,
  showLabel = false,
  muted = false,
  className
}: RemindersBadgeProps) {
  const classes = clsx(
    'c-reminders-badge',
    { 'c-reminders-badge--labeled': showLabel, 'is-muted': muted },
    className
  );

  if (!onOpen) {
    return (
      <span
        className={classes}
        role="img"
        aria-label="Linked to Reminders"
        title="Linked to Reminders"
      >
        <RemindersGlyph />
        {showLabel && <span className="c-reminders-badge__label">Linked to Reminders</span>}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      title={LABEL}
      aria-label={showLabel ? undefined : LABEL}
      // Like the other row controls (`SyncIssueIndicator`): never also select or open the row underneath.
      onMouseDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onClick={event => {
        // On a task row the click must not also select or open the row.
        event.stopPropagation();
        onOpen();
      }}
    >
      <RemindersGlyph />
      {showLabel && <span className="c-reminders-badge__label">{LABEL}</span>}
    </button>
  );
}

export default RemindersBadge;
