import { useState } from 'react';
import { addDays, startOfDay } from 'date-fns';
import type { UrgencyWindow } from '../../models/types';
import { urgencyCutoff } from '../../models/selectors';
import { usePreferences } from '../../state';
import { Calendar } from '../Calendar';

// E3 (VIEWS_SPEC.md §2.4): the deadline question a matrix drop can ask, shown in the shared modal
// (`useModal().openModal`). Closing the dialog without answering is the "cancel" — nothing has been
// applied yet, so the card simply stays where it was.
//
//  - `urgent`: the card was dropped into an Urgent quadrant but has no deadline inside the urgency window.
//    "Due today" is the default action (today is inside every urgency window); the calendar offers any
//    day up to the end of the urgency window (PREFERENCES.md PR3).
//  - `later`: the card was dropped out of Urgent into a Not-urgent quadrant. Pick a date after the urgency
//    window, or clear the deadline — unless the item is committed, since a commitment needs a deadline.

export interface MatrixDeadlinePromptProps {
  kind: 'urgent' | 'later';
  now: Date;
  urgencyWindow: UrgencyWindow;
  /** `later` only: whether "Remove deadline" is offered. */
  canClear?: boolean;
  setDeadline(date: Date | null): void;
}

export function MatrixDeadlinePrompt({
  kind,
  now,
  urgencyWindow,
  canClear = true,
  setDeadline
}: MatrixDeadlinePromptProps) {
  const today = startOfDay(now);
  const lastUrgentDay = startOfDay(urgencyCutoff(now, urgencyWindow));
  const firstNotUrgentDay = addDays(lastUrgentDay, 1);
  const windowText =
    urgencyWindow === 1 ? 'today' : `within ${urgencyWindow} days (counting today)`;
  const [center, setCenter] = useState<Date | undefined>(undefined);
  const { weekStartsOn } = usePreferences();

  if (kind === 'urgent') {
    return (
      <div className="c-options" data-testid="matrix-deadline-prompt">
        <div className="c-options__section">
          <div className="c-matrix-prompt__message">
            Urgent items are due {windowText} or earlier.
          </div>
          <div className="c-options__item" role="button" onClick={() => setDeadline(today)}>
            <div className="c-options__text">Due today</div>
          </div>
        </div>

        <Calendar
          weekStartsOn={weekStartsOn}
          selected={today}
          center={center ?? today}
          onCenterChange={setCenter}
          onSelect={date => setDeadline(date)}
          minDate={today}
          maxDate={lastUrgentDay}
        />
      </div>
    );
  }

  return (
    <div className="c-options" data-testid="matrix-deadline-prompt">
      <div className="c-options__section">
        <div className="c-matrix-prompt__message">
          Not urgent means a deadline after{' '}
          {urgencyWindow === 1 ? 'today' : `the next ${urgencyWindow} days`}. Pick a later date
          {canClear ? ' or remove the deadline.' : '; a committed item needs a deadline.'}
        </div>
      </div>

      <Calendar
        weekStartsOn={weekStartsOn}
        selected={null}
        center={center ?? firstNotUrgentDay}
        onCenterChange={setCenter}
        onSelect={date => setDeadline(date)}
        minDate={firstNotUrgentDay}
      />

      {canClear && (
        <div className="c-options__section">
          <div className="c-options__action" role="button" onClick={() => setDeadline(null)}>
            Remove deadline
          </div>
        </div>
      )}
    </div>
  );
}

export default MatrixDeadlinePrompt;
