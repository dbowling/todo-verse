import { useId } from 'react';

// The Matrix card's "Urgent means" picker (PREFERENCES.md PR3, PR8). Passed to `WaysOfWorking`'s
// `settings` slot for `view.eisenhower`. Deliberately has no `disabled` prop: preferences work offline
// (PR2), so it stays enabled when the flag switches are disabled.

export type UrgencyWindowValue = 1 | 2 | 3 | 7;

const OPTIONS: { value: UrgencyWindowValue; label: string }[] = [
  { value: 1, label: 'Due today' },
  { value: 2, label: 'Within 2 days' },
  { value: 3, label: 'Within 3 days' },
  { value: 7, label: 'Within 7 days' }
];

export interface UrgencyWindowPickerProps {
  value: UrgencyWindowValue;
  onChange(value: UrgencyWindowValue): void;
}

export function UrgencyWindowPicker({ value, onChange }: UrgencyWindowPickerProps) {
  const id = useId();

  return (
    <div className="c-settings__field c-settings__field--inline">
      <label className="c-settings__label" htmlFor={id}>
        Urgent means
      </label>
      <select
        id={id}
        className="c-settings__select"
        value={value}
        onChange={event => onChange(Number(event.target.value) as UrgencyWindowValue)}
      >
        {OPTIONS.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export default UrgencyWindowPicker;
