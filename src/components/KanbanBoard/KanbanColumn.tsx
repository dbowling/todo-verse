import { Fragment, useState } from 'react';
import { format, isTomorrow, isSameYear, differenceInCalendarDays } from 'date-fns';
import clsx from 'clsx';
import type { Item, ThingsData } from '../../models/types';
import { Icon, type IconName } from '../Icon';
import { KanbanCard } from './KanbanCard';
import type { BoardColumnId } from './boardColumns';

export const COLUMN_META: Record<BoardColumnId, { label: string; icon: IconName }> = {
  inbox: { label: 'Inbox', icon: 'inbox' },
  today: { label: 'Today', icon: 'today' },
  upcoming: { label: 'Upcoming', icon: 'upcoming' },
  anytime: { label: 'Anytime', icon: 'anytime' },
  someday: { label: 'Someday', icon: 'someday' },
  done: { label: 'Done', icon: 'logbook' }
};

// KB13 (VIEWS_SPEC.md §1.1/§1.2): Anytime shows its first 25 cards, then a "Show N more" button that
// reveals the rest until you leave the board.
const ANYTIME_CAP = 25;

// VIEWS_SPEC.md §1.2 notes: "a small date divider when the date changes ('Tomorrow', 'Wed 30',
// 'October 4'), like the Upcoming list's groups but per day" -- unlike `upcomingGroup`
// (`src/models/selectors.ts`), which groups the *list* by month. Not spec'd more precisely than the three
// examples, so this picks a reasonable rule: "Tomorrow" for tomorrow, a weekday for the next six days,
// and a bare month/day beyond that (plus the year, crossing into a different one) -- decided here rather
// than left ambiguous; worth the owner's review alongside the rest of this mockup.
function upcomingDayLabel(date: Date, now: Date): string {
  if (isTomorrow(date)) {
    return 'Tomorrow';
  }
  if (differenceInCalendarDays(date, now) <= 6) {
    return format(date, 'EEE d');
  }
  return format(date, isSameYear(date, now) ? 'MMMM d' : 'MMMM d, yyyy');
}

function dayKey(date: Date): string {
  return date.toDateString();
}

interface KanbanColumnProps {
  id: BoardColumnId;
  items: Item[];
  data: ThingsData;
  now: Date;
}

export function KanbanColumn({ id, items, data, now }: KanbanColumnProps) {
  const meta = COLUMN_META[id];
  const emptyText = id === 'inbox' ? 'Inbox Zero' : 'Nothing here';

  // KB13: local state, not persisted -- resets whenever this column (and so the board it belongs to)
  // unmounts, e.g. navigating away and back.
  const [showAllAnytime, setShowAllAnytime] = useState(false);
  const isCapped = id === 'anytime' && !showAllAnytime && items.length > ANYTIME_CAP;
  const visibleItems = isCapped ? items.slice(0, ANYTIME_CAP) : items;
  const hiddenCount = items.length - visibleItems.length;

  return (
    <div
      className={clsx('c-kanban-column', `c-kanban-column--${id}`, id === 'done' && 'is-muted')}
      data-testid={`kanban-column-${id}`}
    >
      <div className="c-kanban-column__header">
        <Icon name={meta.icon} className={`c-icon c-icon--18 c-icon--${meta.icon}`} />
        <div className="c-kanban-column__title">{meta.label}</div>
        <div className="c-kanban-column__count">{items.length}</div>
      </div>

      <div className="c-kanban-column__body">
        {items.length === 0 ? (
          <div className="c-kanban-column__empty">{emptyText}</div>
        ) : id === 'upcoming' ? (
          <UpcomingCards items={visibleItems} data={data} now={now} />
        ) : (
          visibleItems.map(item => <KanbanCard key={item.id} item={item} data={data} now={now} />)
        )}

        {hiddenCount > 0 && (
          <button
            type="button"
            className="c-kanban-column__show-more"
            onClick={() => setShowAllAnytime(true)}
          >
            Show {hiddenCount} more
          </button>
        )}

        {id === 'done' && (
          <button type="button" className="c-kanban-column__show-logbook">
            Show Logbook
          </button>
        )}
      </div>
    </div>
  );
}

function UpcomingCards({ items, data, now }: { items: Item[]; data: ThingsData; now: Date }) {
  let lastKey: string | null = null;

  return (
    <>
      {items.map(item => {
        const date = item.upcomingAt;
        const key = date ? dayKey(date) : null;
        const showDivider = date !== null && key !== lastKey;
        lastKey = key;

        return (
          <Fragment key={item.id}>
            {showDivider && (
              <div className="c-kanban-column__day-divider">{upcomingDayLabel(date, now)}</div>
            )}
            <KanbanCard item={item} data={data} now={now} />
          </Fragment>
        );
      })}
    </>
  );
}

export default KanbanColumn;
