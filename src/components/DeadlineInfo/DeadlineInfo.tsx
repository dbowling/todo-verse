import { differenceInCalendarDays } from 'date-fns';
import clsx from 'clsx';
import { useClock } from '../../state';

// Ported from `../app/components/deadline-info.js` / `../app/templates/components/deadline-info.hbs`.
// `clock` service -> `useClock()`; moment `diff('days')` -> date-fns `differenceInCalendarDays`
// (hours/minutes on the current date are ignored, matching the Ember component's comment).

export interface DeadlineInfoProps {
  deadline: Date;
  className?: string;
}

export function DeadlineInfo({ deadline, className }: DeadlineInfoProps) {
  const currentDate = useClock();
  const today = new Date(currentDate.toDateString());

  const daysLeft = differenceInCalendarDays(deadline, today);
  const isToday = daysLeft === 0;
  const isOverdue = daysLeft < 0;

  const deadlineInfo = isToday
    ? 'today'
    : (() => {
        const daysCount = Math.abs(daysLeft);
        const daysOrDay = `day${daysCount > 1 ? 's' : ''}`;
        const leftOrAgo = isOverdue ? 'ago' : 'left';
        return `${daysCount} ${daysOrDay} ${leftOrAgo}`;
      })();

  return (
    <div className={clsx(className, isToday && 'is-today', isOverdue && 'is-overdue')}>
      {deadlineInfo}
    </div>
  );
}

export default DeadlineInfo;
