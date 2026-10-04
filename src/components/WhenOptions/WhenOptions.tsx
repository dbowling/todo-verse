import { useState } from 'react';
import { startOfDay } from 'date-fns';
import type { When } from '../../models/types';
import { Icon } from '../Icon';
import { usePreferences } from '../../state';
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
  /** KB20 (VIEWS_SPEC.md §1.10): every When date picker offers today and later only — the calendar's
   * `minDate` is derived from this rather than special-cased per call site. Defaults to `new Date()` so
   * existing call sites/stories that don't pass it (yet) keep working. */
  now?: Date;
}

export function WhenOptions({ selectedDate = null, setWhen, now = new Date() }: WhenOptionsProps) {
  const [center, setCenter] = useState<Date | undefined>(undefined);
  const { weekStartsOn } = usePreferences();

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
        weekStartsOn={weekStartsOn}
        selected={selectedDate}
        center={center ?? selectedDate ?? undefined}
        onCenterChange={setCenter}
        onSelect={date => setWhen('upcoming', date)}
        minDate={startOfDay(now)}
      />
    </div>
  );
}

export default WhenOptions;
