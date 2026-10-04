// The pure field mapping of the Apple Reminders bridge (REMINDERS_SYNC.md §7), both directions: dates as
// calendar days, the scheduled date ⇄ due date, status ⇄ completion, names and notes, the deadline alarm.
// Nothing here reads a clock, the store or the adapter; `now` is always an argument. `reconcile.ts` (§8) is
// the only caller that matters, and merges what these functions produce.
//
// Dates. Toverse's `upcomingAt` and `deadline` are calendar days held as local-midnight `Date`s (DATA_MODEL
// §5.4), and Reminders' due date is calendar components (`{ date: 'YYYY-MM-DD', time?: 'HH:MM' }`), never an
// instant (§6.2 "Dates"). So every comparison in the bridge goes through `localDateString`, the local
// calendar date, which cannot drift across a DST change or a time zone. The helpers read the *process's*
// time zone (`getFullYear`/`getMonth`/`getDate`), like the rest of the app (`differenceInCalendarDays` in
// `selectors.ts`); tests switch it with `vi.stubEnv('TZ', …)`, which Node honors at runtime.

import type { Status, Task, When } from '../models/types';
import type { MirroredFields, ReminderRecord } from './types';

/** The title Reminders itself gives an item saved without one (§7 `name` row). */
export const EMPTY_REMINDER_TITLE = 'New Reminder';

/** A due date as the shadow and the adapter hold it: a calendar day, and a time of day only when the user
 * set one in Reminders (Toverse never invents one, R11, §9.4). */
export interface Due {
  /** `YYYY-MM-DD`. */
  date: string;
  /** `HH:MM`. */
  time?: string;
}

/** The scheduling pair of a task: `when` and `upcomingAt` (a calendar day at local midnight, or `null`). */
export interface Schedule {
  when: When;
  upcomingAt: Date | null;
}

// --- Calendar days -----------------------------------------------------------------------------------

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** `YYYY-MM-DD` of `date` in local time: the calendar day the user sees, whatever the offset. */
export function localDateString(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

/** Local midnight of the calendar day `YYYY-MM-DD` (the inverse of `localDateString`). Built from components
 * rather than parsed as an instant, so `'2026-03-08'` is March 8th in every zone, including on a day whose
 * midnight doesn't exist (a DST gap at 00:00 lands on 01:00 of the same day). Throws a `RangeError` for a
 * malformed or impossible date (`2026-02-30`) instead of letting `Date` roll it over. */
export function dateFromLocalDateString(value: string): Date {
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    throw new RangeError(`Not a YYYY-MM-DD date: ${JSON.stringify(value)}`);
  }
  const year = Number(match[1]);
  const date = new Date(year, Number(match[2]) - 1, Number(match[3]));
  if (year < 100) {
    date.setFullYear(year); // `new Date(99, …)` means 1999
  }
  if (localDateString(date) !== value) {
    throw new RangeError(`Not a real calendar date: ${value}`);
  }
  return date;
}

/** Today's local calendar day, `YYYY-MM-DD`. */
export function isoToday(now: Date): string {
  return localDateString(now);
}

// --- Scheduled date ⇄ due date (§7 `when` + `upcomingAt` row) ---------------------------------------------

/** The due date a task asks for: `today` → today; `upcoming` with a date → that date; `anytime`, `someday`
 * (and an `upcoming` task without a date, which the app never produces) → none. `preserveTime` is the
 * reminder's existing time of day, carried over when only the date changes; with it `undefined` the due
 * date is date-only. Toverse never invents a time. */
export function dueFromTask(
  task: Pick<Task, 'when' | 'upcomingAt'>,
  now: Date,
  preserveTime?: string
): Due | null {
  let date: string;
  if (task.when === 'today') {
    date = isoToday(now);
  } else if (task.when === 'upcoming' && task.upcomingAt) {
    date = localDateString(task.upcomingAt);
  } else {
    return null;
  }
  return preserveTime ? { date, time: preserveTime } : { date };
}

/** The scheduling a due date means in Toverse: due today or earlier → `today` (an overdue reminder is "today"
 * in both apps, §9.4); later → `upcoming` on that day; none → `anytime`, except that a task already
 * `someday` or `anytime` stays as it is (those two have no due date either way, so the absence of one says
 * nothing). */
export function whenFromDue(due: Due | null, now: Date, previous: Schedule): Schedule {
  if (due === null) {
    if (previous.when === 'someday' || previous.when === 'anytime') {
      return { when: previous.when, upcomingAt: previous.upcomingAt };
    }
    return { when: 'anytime', upcomingAt: null };
  }
  if (due.date <= isoToday(now)) {
    return { when: 'today', upcomingAt: null };
  }
  return { when: 'upcoming', upcomingAt: dateFromLocalDateString(due.date) };
}

/** What Toverse can tell about a due date: `''` for none, `'today'` for any day up to today (an overdue
 * reminder and a `today` task look the same in Toverse, and a `today` task's own date moves every midnight),
 * else the day itself. Two dues with the same key are the same schedule as far as Toverse is concerned. */
export function scheduleKey(due: Due | null, now: Date): string {
  if (due === null) return '';
  return due.date <= isoToday(now) ? 'today' : due.date;
}

/** `true` when two dues are the same schedule to Toverse (`scheduleKey`), ignoring the time of day. */
export function sameSchedule(a: Due | null, b: Due | null, now: Date): boolean {
  return scheduleKey(a, now) === scheduleKey(b, now);
}

/** Exact equality of two dues, date and time of day (what Reminders itself would call a change). */
export function dueEquals(a: Due | null, b: Due | null): boolean {
  if (a === null || b === null) return a === b;
  return a.date === b.date && (a.time ?? null) === (b.time ?? null);
}

/** Exact equality of two `when`/`upcomingAt` pairs, `upcomingAt` by calendar day. */
export function scheduleEquals(a: Schedule, b: Schedule): boolean {
  if (a.when !== b.when) return false;
  const left = a.upcomingAt ? localDateString(a.upcomingAt) : null;
  const right = b.upcomingAt ? localDateString(b.upcomingAt) : null;
  return left === right;
}

// --- Status ⇄ completion (§7 `status` row) -----------------------------------------------------------------

/** `completed` and `canceled` both read as a completed reminder (canceled is lossy: Reminders has no such
 * state, so the shadow remembers it); `new` is an open one. */
export function completedFromStatus(status: Status): boolean {
  return status !== 'new';
}

/** The Toverse status for a reminder's completion. Open → `new`. Completed → `completed`, except that a
 * task the shadow remembers as `canceled` in Toverse stays `canceled` while Reminders still shows it
 * completed. A reminder reopened in Reminders therefore turns a canceled task `new`, as the spec asks. */
export function statusFromCompleted(
  completed: boolean,
  shadowEntry: Pick<MirroredFields, 'completed' | 'canceledInToverse'> | null | undefined
): Status {
  if (!completed) return 'new';
  return shadowEntry?.completed && shadowEntry.canceledInToverse ? 'canceled' : 'completed';
}

// --- Names and notes (§7 `name`, `notes` rows) -----------------------------------------------------------

/** A title as both sides compare it: verbatim, except that an empty one is "New Reminder", as the Reminders
 * app itself does. Applied to both sides so a blank Toverse name and Reminders' "New Reminder" are equal. */
export function normalizeName(name: string): string {
  return name.trim() === '' ? EMPTY_REMINDER_TITLE : name;
}

/** Reminders reports no notes as `null`, Toverse as `''`. */
export function normalizeNotes(notes: string | null): string {
  return notes ?? '';
}

/** The `notes` value to write to Reminders: `''` becomes `null`, which is what an empty note is there. */
export function notesForReminder(notes: string): string | null {
  return notes === '' ? null : notes;
}

// --- Mirrored fields (the shadow entry shape, §8.1) ---------------------------------------------------------

/** The deadline alarm's date for a task (§7.1): the deadline's local calendar day, or `null` without one. */
export function deadlineAlarmDateFromTask(task: Pick<Task, 'deadline'>): string | null {
  return task.deadline ? localDateString(task.deadline) : null;
}

/** The mirrored fields of a task, "on Toverse's terms" (`due` through `dueFromTask`, which depends on
 * `now` for `today`). `listId` is the Reminders list its location maps to (reconcile works that out from the
 * pairings), and `deadlineAlarmDate` the alarm date its deadline asks for. */
export function mirroredFieldsFromTask(
  task: Task,
  listId: string,
  deadlineAlarmDate: string | null,
  now: Date
): MirroredFields {
  return {
    name: normalizeName(task.name),
    notes: task.notes,
    completed: completedFromStatus(task.status),
    canceledInToverse: task.status === 'canceled',
    due: dueFromTask(task, now),
    listId,
    deadlineAlarmDate
  };
}

/** The mirrored fields of a reminder, "on Reminders' terms". The deadline alarm is never read back (§7.1),
 * so `deadlineAlarmDate` is `null` here and reconcile ignores it on this side. A due date's time zone is
 * dropped: the bridge treats a due date as a calendar day and a time of day. */
export function mirroredFieldsFromReminder(
  record: Pick<ReminderRecord, 'title' | 'notes' | 'completed' | 'due' | 'listId'>
): MirroredFields {
  return {
    name: normalizeName(record.title),
    notes: normalizeNotes(record.notes),
    completed: record.completed,
    canceledInToverse: false,
    due: record.due
      ? record.due.time
        ? { date: record.due.date, time: record.due.time }
        : { date: record.due.date }
      : null,
    listId: record.listId,
    deadlineAlarmDate: null
  };
}
