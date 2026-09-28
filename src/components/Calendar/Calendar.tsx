import {
  addMonths,
  isAfter,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isBefore,
  isSameDay,
  isSameMonth,
  isToday as dateIsToday,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths
} from 'date-fns';
import { useMemo, useState } from 'react';
import clsx from 'clsx';

// Replacement for `ember-power-calendar` (v0.9), built with `date-fns`. It emits the same
// `ember-power-calendar-*` class names the real addon produces so `src/styles/components/calendar.css`
// (copied verbatim from `../app/styles`) applies unchanged. See `../app/templates/components/when-options.hbs`
// and `deadline-options.hbs` for the two call sites (`{{calendar.nav}}` + `{{calendar.days}}`).

const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export interface CalendarProps {
  /** Currently selected date, or `null` for no selection. */
  selected: Date | null;
  /** Called with the clicked day. */
  onSelect(date: Date): void;
  /** Days before this date are not interactive/selectable. */
  minDate?: Date | null;
  /** Days after this date are not interactive/selectable (E3: an Urgent deadline is today or earlier). */
  maxDate?: Date | null;
  /** Controlled month being displayed. Defaults to `selected` (or today) when omitted. */
  center?: Date;
  /** Called when the displayed month changes (nav arrows). Required to control `center`. */
  onCenterChange?(date: Date): void;
}

export function Calendar({
  selected,
  onSelect,
  minDate = null,
  maxDate = null,
  center,
  onCenterChange
}: CalendarProps) {
  const [internalCenter, setInternalCenter] = useState<Date>(() => selected ?? new Date());
  const effectiveCenter = center ?? internalCenter;

  function changeCenter(next: Date) {
    if (onCenterChange) {
      onCenterChange(next);
    } else {
      setInternalCenter(next);
    }
  }

  const weeks = useMemo(() => {
    const monthStart = startOfMonth(effectiveCenter);
    const monthEnd = endOfMonth(effectiveCenter);
    const gridStart = startOfWeek(monthStart);
    const gridEnd = endOfWeek(monthEnd);
    const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

    const result: Date[][] = [];
    for (let i = 0; i < days.length; i += 7) {
      result.push(days.slice(i, i + 7));
    }
    return result;
  }, [effectiveCenter]);

  const minDay = minDate ? startOfDay(minDate) : null;
  const maxDay = maxDate ? startOfDay(maxDate) : null;

  return (
    <div className="ember-power-calendar">
      <div className="ember-power-calendar-nav">
        <button
          type="button"
          className="ember-power-calendar-nav-control ember-power-calendar-nav-control--previous"
          onClick={() => changeCenter(subMonths(effectiveCenter, 1))}
        >
          ‹
        </button>

        <div className="ember-power-calendar-nav-title">{format(effectiveCenter, 'MMMM yyyy')}</div>

        <button
          type="button"
          className="ember-power-calendar-nav-control ember-power-calendar-nav-control--next"
          onClick={() => changeCenter(addMonths(effectiveCenter, 1))}
        >
          ›
        </button>
      </div>

      <div className="ember-power-calendar-days">
        <div className="ember-power-calendar-row ember-power-calendar-weekdays">
          {WEEKDAY_LABELS.map(label => (
            <div key={label} className="ember-power-calendar-weekday">
              {label}
            </div>
          ))}
        </div>

        {weeks.map(week => (
          <div key={week[0].toISOString()} className="ember-power-calendar-row">
            {week.map(day => {
              const isOtherMonth = !isSameMonth(day, effectiveCenter);
              const isDisabled =
                (minDay !== null && isBefore(day, minDay)) ||
                (maxDay !== null && isAfter(day, maxDay));

              return (
                <div
                  key={day.toISOString()}
                  role="button"
                  tabIndex={isDisabled ? -1 : 0}
                  className={clsx('ember-power-calendar-day', {
                    'ember-power-calendar-day--current-month': !isOtherMonth,
                    'ember-power-calendar-day--other-month': isOtherMonth,
                    'ember-power-calendar-day--today': dateIsToday(day),
                    'ember-power-calendar-day--selected':
                      selected !== null && isSameDay(day, selected),
                    'ember-power-calendar-day--disabled': isDisabled,
                    'ember-power-calendar-day--interactive': !isDisabled
                  })}
                  aria-disabled={isDisabled}
                  onClick={() => {
                    if (!isDisabled) {
                      onSelect(day);
                    }
                  }}
                >
                  {day.getDate()}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export default Calendar;
