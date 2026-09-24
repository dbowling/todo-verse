import { useState } from 'react';
import type { When } from '../../models/types';
import { Icon } from '../Icon';
import { Calendar } from '../Calendar';

// Ports `../app/components/when-options.js` + `../app/templates/components/when-options.hbs`.

const WHEN_OPTIONS: Extract<When, 'today' | 'anytime' | 'someday'>[] = [
  'today',
  'anytime',
  'someday'
];

export interface WhenOptionsProps {
  /** Currently selected "upcoming" date, shown/selected in the calendar. */
  selectedDate?: Date | null;
  /** `(when, date?)` — `date` is only passed for `when === 'upcoming'`. */
  setWhen(when: When, date?: Date): void;
}

export function WhenOptions({ selectedDate = null, setWhen }: WhenOptionsProps) {
  const [center, setCenter] = useState<Date | undefined>(undefined);

  return (
    <div className="c-options">
      <div className="c-options__section">
        {WHEN_OPTIONS.map(when => (
          <div
            key={when}
            className="c-options__item u-capitalize"
            onClick={() => setWhen(when)}
            data-test-when-options-item={when}
          >
            <Icon name={when} className={`c-icon c-icon--18 c-icon--${when}`} />

            <div className="c-options__text">{when}</div>
          </div>
        ))}
      </div>

      <Calendar
        selected={selectedDate}
        center={center ?? selectedDate ?? undefined}
        onCenterChange={setCenter}
        onSelect={date => setWhen('upcoming', date)}
      />
    </div>
  );
}

export default WhenOptions;
