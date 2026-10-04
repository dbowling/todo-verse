import { useState } from 'react';
import { usePreferences } from '../../state';
import { Calendar } from '../Calendar';

// Ports `../app/components/deadline-options.js` + `../app/templates/components/deadline-options.hbs`.

export interface DeadlineOptionsProps {
  value: Date | null;
  setDeadline(date: Date | null): void;
  /** E1: days before this date are disabled (a commitment's deadline is today or later). */
  minDate?: Date;
  /** E1: `false` hides "Remove deadline" (a commitment needs a deadline). Defaults to `true`. */
  canRemove?: boolean;
}

export function DeadlineOptions({
  value,
  setDeadline,
  minDate,
  canRemove = true
}: DeadlineOptionsProps) {
  const [center, setCenter] = useState<Date | undefined>(undefined);
  const { weekStartsOn } = usePreferences();

  return (
    <div className="c-options">
      <Calendar
        weekStartsOn={weekStartsOn}
        selected={value}
        center={center ?? value ?? undefined}
        onCenterChange={setCenter}
        onSelect={date => setDeadline(date)}
        minDate={minDate}
      />

      {canRemove && (
        <div className="c-options__section">
          <div className="c-options__action" onClick={() => setDeadline(null)}>
            Remove deadline
          </div>
        </div>
      )}
    </div>
  );
}

export default DeadlineOptions;
