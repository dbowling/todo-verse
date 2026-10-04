import { useState } from 'react';
import { addDays, startOfDay } from 'date-fns';
import { usePreferences } from '../../state';
import { Calendar } from '../Calendar';

// E3 (VIEWS_SPEC.md §2.4): the deadline question a matrix drop can ask, shown in the shared modal
// (`useModal().openModal`). Closing the dialog without answering is the "cancel" — nothing has been
// applied yet, so the card simply stays where it was.
//
//  - `urgent`: the card was dropped into an Urgent quadrant but has no deadline inside the urgency window.
//    The window is always "the end of today" for now (EM2), so the picker only offers today (and the
//    calendar is limited to it); "Due today" is the default action.
//  - `later`: the card was dropped out of Urgent into a Not-urgent quadrant. Pick a later date, or clear
//    the deadline — unless the item is committed, since a commitment needs a deadline.

export interface MatrixDeadlinePromptProps {
  kind: 'urgent' | 'later';
  now: Date;
  /** `later` only: whether "Remove deadline" is offered. */
  canClear?: boolean;
  setDeadline(date: Date | null): void;
}

export function MatrixDeadlinePrompt({
  kind,
  now,
  canClear = true,
  setDeadline
}: MatrixDeadlinePromptProps) {
  const today = startOfDay(now);
  const [center, setCenter] = useState<Date | undefined>(undefined);
  const { weekStartsOn } = usePreferences();

  if (kind === 'urgent') {
    return (
      <div className="c-options" data-testid="matrix-deadline-prompt">
        <div className="c-options__section">
          <div className="c-matrix-prompt__message">Urgent items are due today or earlier.</div>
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
          maxDate={today}
        />
      </div>
    );
  }

  return (
    <div className="c-options" data-testid="matrix-deadline-prompt">
      <div className="c-options__section">
        <div className="c-matrix-prompt__message">
          Not urgent means a deadline after today. Pick a later date
          {canClear ? ' or remove the deadline.' : '; a committed item needs a deadline.'}
        </div>
      </div>

      <Calendar
        weekStartsOn={weekStartsOn}
        selected={null}
        center={center ?? addDays(today, 1)}
        onCenterChange={setCenter}
        onSelect={date => setDeadline(date)}
        minDate={addDays(today, 1)}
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
