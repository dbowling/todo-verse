import { useId } from 'react';

// The "General" Settings section (PREFERENCES.md §3.1, roadmap P1): holds "Week starts on". Pure and
// props-driven like `WaysOfWorking`; P3 feeds it `usePreferences()`.

/** Monday first (PREFERENCES.md §3.1); values match JS `Date.getDay()` (0 = Sunday … 6 = Saturday). */
const WEEKDAYS: { value: number; label: string }[] = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
  { value: 0, label: 'Sunday' }
];

export interface GeneralSettingsProps {
  /** 0 (Sunday) to 6 (Saturday). */
  weekStartsOn: number;
  onChangeWeekStartsOn(day: number): void;
}

export function GeneralSettings({ weekStartsOn, onChangeWeekStartsOn }: GeneralSettingsProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <section className="c-general-settings">
      <div className="c-settings__field">
        <label className="c-settings__label" htmlFor={id}>
          Week starts on
        </label>
        <select
          id={id}
          className="c-settings__select"
          value={weekStartsOn}
          aria-describedby={hintId}
          onChange={event => onChangeWeekStartsOn(Number(event.target.value))}
        >
          {WEEKDAYS.map(day => (
            <option key={day.value} value={day.value}>
              {day.label}
            </option>
          ))}
        </select>
        <p className="c-settings__hint" id={hintId}>
          Sets the first day of the calendar and of your weekly check-in.
        </p>
      </div>
    </section>
  );
}

export default GeneralSettings;
