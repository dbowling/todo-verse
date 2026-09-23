import { useState } from 'react';
import { Calendar } from '../Calendar';

// Ports `../app/components/deadline-options.js` + `../app/templates/components/deadline-options.hbs`.

export interface DeadlineOptionsProps {
  value: Date | null;
  setDeadline(date: Date | null): void;
}

export function DeadlineOptions({ value, setDeadline }: DeadlineOptionsProps) {
  const [center, setCenter] = useState<Date | undefined>(undefined);

  return (
    <div className="c-options">
      <Calendar
        selected={value}
        center={center ?? value ?? undefined}
        onCenterChange={setCenter}
        onSelect={date => setDeadline(date)}
      />

      <div className="c-options__section">
        <div className="c-options__action" onClick={() => setDeadline(null)}>
          Remove deadline
        </div>
      </div>
    </div>
  );
}

export default DeadlineOptions;
