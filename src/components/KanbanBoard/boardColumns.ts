// Pure grouping logic for the K2 board mockup, implementing VIEWS_SPEC.md §1.2's column table. Kept
// separate from `KanbanBoard.tsx` so it's unit-testable without rendering anything, and so K5 ("Connect
// to the store") can memoize/replace it without touching any component.
//
// Every column reuses the matching list view's selector from `src/models/selectors.ts` where the rule is
// identical (Inbox, Today, Upcoming, Someday's task rule, Done), and only writes out a selector inline
// where §1.2's notes say the board rule differs from the list's: Anytime never repeats a Today item the
// way the Anytime *list* does (UX-1), so it can't reuse `isTaskShownInAnytime`/`isProjectShownInAnytimeAsGroup`.

import { startOfDay, subDays } from 'date-fns';
import type { Item, ThingsData } from '../../models/types';
import {
  isActive,
  isAnytime,
  isProjectInactive,
  isProjectShownInLogbook,
  isProjectShownInSomeday,
  isProjectShownInToday,
  isProjectShownInUpcoming,
  isTaskShownInInbox,
  isTaskShownInLogbook,
  isTaskShownInSomeday,
  isTaskShownInToday,
  isTaskShownInUpcoming,
  isToday
} from '../../models/selectors';
import { compareOrder } from '../../models/order';
import { scopeToFocus, type Focus } from '../../models/focus';

export type BoardColumnId = 'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday' | 'done';

export const BOARD_COLUMN_IDS: BoardColumnId[] = [
  'inbox',
  'today',
  'upcoming',
  'anytime',
  'someday',
  'done'
];

export interface BoardColumn {
  id: BoardColumnId;
  items: Item[];
}

// KB7 (VIEWS_SPEC.md §1.1): "the last 7 days, today included" -- today minus 6 days, at midnight, through
// now.
const DONE_WINDOW_DAYS = 6;

function isWithinDoneWindow(processedAt: Date | null, now: Date): boolean {
  if (!processedAt) {
    return false;
  }
  return processedAt.getTime() >= startOfDay(subDays(now, DONE_WINDOW_DAYS)).getTime();
}

function byOrder(a: Item, b: Item): number {
  return compareOrder(a, b);
}

function byUpcomingThenOrder(a: Item, b: Item): number {
  const aTime = a.upcomingAt?.getTime() ?? 0;
  const bTime = b.upcomingAt?.getTime() ?? 0;
  if (aTime !== bTime) {
    return aTime - bTime;
  }
  return compareOrder(a, b);
}

function byProcessedAtDescending(a: Item, b: Item): number {
  const aTime = a.processedAt?.getTime() ?? 0;
  const bTime = b.processedAt?.getTime() ?? 0;
  return bTime - aTime;
}

/** VIEWS_SPEC.md §1.2's six columns, each already sorted the way that column calls for. */
export function groupIntoColumns(
  data: ThingsData,
  now: Date = new Date(),
  focus: Focus = 'all'
): BoardColumn[] {
  const inboxItems: Item[] = data.tasks.filter(task => isTaskShownInInbox(task, now));

  const todayItems: Item[] = [
    ...data.tasks.filter(task => isTaskShownInToday(task, data, now)),
    ...data.projects.filter(project => isProjectShownInToday(project, now))
  ].sort(byOrder);

  const upcomingItems: Item[] = [
    ...data.tasks.filter(task => isTaskShownInUpcoming(task, data, now)),
    ...data.projects.filter(project => isProjectShownInUpcoming(project, now))
  ].sort(byUpcomingThenOrder);

  // Board-only rule (VIEWS_SPEC.md §1.2 notes): unlike the Anytime list, this never repeats a Today item.
  const anytimeItems: Item[] = [
    ...data.tasks.filter(
      task =>
        isAnytime(task) &&
        !isToday(task, now) &&
        isActive(task, now) &&
        !task.isInbox &&
        !isProjectInactive(task, data, now)
    ),
    ...data.projects.filter(
      project => isAnytime(project) && !isToday(project, now) && isActive(project, now)
    )
  ].sort(byOrder);

  const somedayItems: Item[] = [
    ...data.tasks.filter(task => isTaskShownInSomeday(task, data, now)),
    ...data.projects.filter(project => isProjectShownInSomeday(project))
  ].sort(byOrder);

  const doneItems: Item[] = [
    ...data.tasks.filter(
      task => isTaskShownInLogbook(task, data) && isWithinDoneWindow(task.processedAt, now)
    ),
    ...data.projects.filter(
      project => isProjectShownInLogbook(project) && isWithinDoneWindow(project.processedAt, now)
    )
  ].sort(byProcessedAtDescending);

  // AF2 (AREAS_AND_OKRS §3.3): every column is scoped by focus; scoping keeps each column's sort.
  const scoped = (items: Item[]) => scopeToFocus(items, focus, data);

  return [
    { id: 'inbox', items: scoped([...inboxItems].sort(byOrder)) },
    { id: 'today', items: scoped(todayItems) },
    { id: 'upcoming', items: scoped(upcomingItems) },
    { id: 'anytime', items: scoped(anytimeItems) },
    { id: 'someday', items: scoped(somedayItems) },
    { id: 'done', items: scoped(doneItems) }
  ];
}
