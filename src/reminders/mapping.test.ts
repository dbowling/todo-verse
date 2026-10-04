import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_REMINDER_TITLE,
  completedFromStatus,
  deadlineAlarmDateFromTask,
  dateFromLocalDateString,
  dueEquals,
  dueFromTask,
  isoToday,
  localDateString,
  mirroredFieldsFromReminder,
  mirroredFieldsFromTask,
  normalizeName,
  normalizeNotes,
  notesForReminder,
  sameSchedule,
  scheduleEquals,
  scheduleKey,
  statusFromCompleted,
  whenFromDue
} from './mapping';
import { makeReminder, makeTask } from './testHarness';

// The date helpers read the process's time zone, like the rest of the app. Node honors a change of
// `process.env.TZ` at runtime, so `vi.stubEnv('TZ', …)` really switches zone for the code under test (the
// zone-switch test below asserts the offsets, so a platform where that stops working fails loudly instead of
// passing vacuously).
afterEach(() => {
  vi.unstubAllEnvs();
});

const ZONES = [
  'UTC',
  'America/Los_Angeles',
  'Pacific/Auckland',
  'Asia/Kolkata',
  'Pacific/Kiritimati'
] as const;

describe('time zone switching (test infrastructure)', () => {
  it('changes the offset the Date helpers see', () => {
    const offsets = ['UTC', 'America/Los_Angeles', 'Pacific/Auckland', 'Asia/Kolkata'].map(zone => {
      vi.stubEnv('TZ', zone);
      return new Date(2026, 0, 15, 12).getTimezoneOffset();
    });
    expect(offsets).toEqual([0, 480, -780, -330]);
  });
});

describe('local calendar days', () => {
  it.each(ZONES)('round-trips every day of 2026 and 2027 in %s', zone => {
    vi.stubEnv('TZ', zone);
    const start = new Date(2026, 0, 1);
    for (let offset = 0; offset < 730; offset += 1) {
      const day = new Date(start);
      day.setDate(start.getDate() + offset);
      const text = localDateString(day);
      const back = dateFromLocalDateString(text);
      expect(localDateString(back)).toBe(text);
      expect(back.getDate()).toBe(day.getDate());
    }
  });

  it('keeps the calendar day at the noon and late-evening of a day, not only at midnight', () => {
    vi.stubEnv('TZ', 'Pacific/Auckland');
    expect(localDateString(new Date(2026, 5, 15, 23, 59, 59))).toBe('2026-06-15');
    expect(localDateString(new Date(2026, 5, 15, 0, 0, 0))).toBe('2026-06-15');
    // The same instant is the 15th in Auckland and still the 14th in Los Angeles: a date string is the local
    // day, never UTC (which is why the adapter's `due` is calendar components, not an instant).
    const instant = new Date(2026, 5, 15, 1, 0, 0);
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(localDateString(instant)).toBe('2026-06-14');
  });

  it('is local midnight, on DST transition days too', () => {
    const transitions: Array<[string, string]> = [
      ['America/Los_Angeles', '2026-03-08'], // spring forward (02:00 → 03:00)
      ['America/Los_Angeles', '2026-11-01'], // fall back (02:00 → 01:00)
      ['Pacific/Auckland', '2026-09-27'], // spring forward
      ['Pacific/Auckland', '2026-04-05'], // fall back
      ['Europe/London', '2026-03-29'],
      ['Australia/Lord_Howe', '2026-10-04'] // a 30 minute shift
    ];
    for (const [zone, day] of transitions) {
      vi.stubEnv('TZ', zone);
      const date = dateFromLocalDateString(day);
      expect(localDateString(date), `${zone} ${day}`).toBe(day);
      expect(date.getHours(), `${zone} ${day}`).toBe(0);
    }
  });

  it('survives a day whose midnight does not exist (the DST gap is at 00:00)', () => {
    // São Paulo moved its clocks at midnight until 2018: 2018-11-04 00:00 never happened.
    vi.stubEnv('TZ', 'America/Sao_Paulo');
    const date = dateFromLocalDateString('2018-11-04');
    expect(localDateString(date)).toBe('2018-11-04');
    expect(date.getHours()).toBe(1);
  });

  it('rejects malformed and impossible dates instead of rolling them over', () => {
    expect(() => dateFromLocalDateString('2026-02-30')).toThrow(RangeError);
    expect(() => dateFromLocalDateString('2026-13-01')).toThrow(RangeError);
    expect(() => dateFromLocalDateString('26-1-1')).toThrow(RangeError);
    expect(() => dateFromLocalDateString('')).toThrow(RangeError);
    expect(dateFromLocalDateString('2028-02-29').getDate()).toBe(29);
  });

  it('handles years below 100', () => {
    expect(localDateString(dateFromLocalDateString('0099-01-05'))).toBe('0099-01-05');
  });

  it('isoToday is the local day of `now`', () => {
    vi.stubEnv('TZ', 'Pacific/Kiritimati'); // UTC+14
    expect(isoToday(new Date(2026, 9, 4, 0, 30))).toBe('2026-10-04');
    expect(isoToday(new Date(2026, 9, 4, 23, 30))).toBe('2026-10-04');
  });
});

const NOW = new Date(2026, 9, 4, 10, 0, 0); // Sunday 2026-10-04, 10:00 local

describe('dueFromTask (§7 `when` + `upcomingAt` row, Toverse → Reminders)', () => {
  it.each(ZONES)('today is a date-only due today (%s)', zone => {
    vi.stubEnv('TZ', zone);
    const now = new Date(2026, 9, 4, 10, 0, 0);
    expect(dueFromTask({ when: 'today', upcomingAt: null }, now)).toEqual({ date: '2026-10-04' });
  });

  it('upcoming with a date is due that date', () => {
    expect(dueFromTask({ when: 'upcoming', upcomingAt: new Date(2026, 9, 20) }, NOW)).toEqual({
      date: '2026-10-20'
    });
  });

  it('upcoming reads the local calendar day of upcomingAt, however far from midnight it is', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(
      dueFromTask({ when: 'upcoming', upcomingAt: new Date(2026, 9, 20, 23, 59) }, NOW)
    ).toEqual({
      date: '2026-10-20'
    });
  });

  it('anytime and someday have no due date, whatever upcomingAt holds', () => {
    expect(dueFromTask({ when: 'anytime', upcomingAt: null }, NOW)).toBeNull();
    expect(dueFromTask({ when: 'someday', upcomingAt: null }, NOW)).toBeNull();
    expect(dueFromTask({ when: 'someday', upcomingAt: new Date(2026, 9, 20) }, NOW)).toBeNull();
  });

  it('an upcoming task without a date has no due date', () => {
    expect(dueFromTask({ when: 'upcoming', upcomingAt: null }, NOW)).toBeNull();
  });

  it('carries the reminder time over when asked, and never invents one', () => {
    expect(dueFromTask({ when: 'today', upcomingAt: null }, NOW, '09:30')).toEqual({
      date: '2026-10-04',
      time: '09:30'
    });
    expect(dueFromTask({ when: 'today', upcomingAt: null }, NOW)).toEqual({ date: '2026-10-04' });
    expect(dueFromTask({ when: 'anytime', upcomingAt: null }, NOW, '09:30')).toBeNull();
  });
});

describe('whenFromDue (§7 `when` + `upcomingAt` row, Reminders → Toverse)', () => {
  const anytime = { when: 'anytime', upcomingAt: null } as const;

  it('due today or earlier is today, with no upcomingAt', () => {
    expect(whenFromDue({ date: '2026-10-04' }, NOW, anytime)).toEqual({
      when: 'today',
      upcomingAt: null
    });
    expect(whenFromDue({ date: '2026-09-01' }, NOW, anytime)).toEqual({
      when: 'today',
      upcomingAt: null
    });
    expect(whenFromDue({ date: '2026-10-04', time: '23:59' }, NOW, anytime).when).toBe('today');
  });

  it.each(ZONES)('due later is upcoming on that local day (%s)', zone => {
    vi.stubEnv('TZ', zone);
    const now = new Date(2026, 9, 4, 10, 0, 0);
    const result = whenFromDue({ date: '2026-10-05' }, now, anytime);
    expect(result.when).toBe('upcoming');
    expect(localDateString(result.upcomingAt!)).toBe('2026-10-05');
  });

  it('keeps the time zone out of it: the day is the day in every zone', () => {
    for (const zone of ZONES) {
      vi.stubEnv('TZ', zone);
      const now = new Date(2026, 2, 7, 23, 0, 0);
      const result = whenFromDue({ date: '2026-03-08', time: '00:30' }, now, anytime);
      expect(localDateString(result.upcomingAt!), zone).toBe('2026-03-08');
    }
  });

  it('no due date becomes anytime from today or upcoming', () => {
    expect(whenFromDue(null, NOW, { when: 'today', upcomingAt: null })).toEqual(anytime);
    expect(whenFromDue(null, NOW, { when: 'upcoming', upcomingAt: new Date(2026, 9, 20) })).toEqual(
      anytime
    );
  });

  it('no due date leaves someday and anytime unchanged', () => {
    expect(whenFromDue(null, NOW, { when: 'someday', upcomingAt: null })).toEqual({
      when: 'someday',
      upcomingAt: null
    });
    expect(whenFromDue(null, NOW, anytime)).toEqual(anytime);
  });

  it('a due date takes a someday task out of someday', () => {
    expect(
      whenFromDue({ date: '2026-10-06' }, NOW, { when: 'someday', upcomingAt: null }).when
    ).toBe('upcoming');
  });

  it('round-trips with dueFromTask for today and upcoming', () => {
    const upcoming = whenFromDue({ date: '2026-12-25' }, NOW, anytime);
    expect(dueFromTask(upcoming, NOW)).toEqual({ date: '2026-12-25' });
    const today = whenFromDue({ date: '2026-10-04' }, NOW, anytime);
    expect(dueFromTask(today, NOW)).toEqual({ date: '2026-10-04' });
  });
});

describe('schedule comparison', () => {
  it('scheduleKey folds every day up to today into "today"', () => {
    expect(scheduleKey(null, NOW)).toBe('');
    expect(scheduleKey({ date: '2026-10-04' }, NOW)).toBe('today');
    expect(scheduleKey({ date: '2026-01-01' }, NOW)).toBe('today');
    expect(scheduleKey({ date: '2026-10-05' }, NOW)).toBe('2026-10-05');
  });

  it('sameSchedule ignores the time of day, dueEquals does not', () => {
    expect(sameSchedule({ date: '2026-10-06', time: '09:00' }, { date: '2026-10-06' }, NOW)).toBe(
      true
    );
    expect(dueEquals({ date: '2026-10-06', time: '09:00' }, { date: '2026-10-06' })).toBe(false);
    expect(dueEquals({ date: '2026-10-06' }, { date: '2026-10-06' })).toBe(true);
    expect(dueEquals(null, null)).toBe(true);
    expect(dueEquals(null, { date: '2026-10-06' })).toBe(false);
  });

  it('scheduleEquals compares upcomingAt by calendar day', () => {
    expect(
      scheduleEquals(
        { when: 'upcoming', upcomingAt: new Date(2026, 9, 6, 0, 0) },
        { when: 'upcoming', upcomingAt: new Date(2026, 9, 6, 15, 0) }
      )
    ).toBe(true);
    expect(
      scheduleEquals(
        { when: 'upcoming', upcomingAt: new Date(2026, 9, 6) },
        { when: 'upcoming', upcomingAt: new Date(2026, 9, 7) }
      )
    ).toBe(false);
    expect(
      scheduleEquals({ when: 'today', upcomingAt: null }, { when: 'anytime', upcomingAt: null })
    ).toBe(false);
  });
});

describe('status ⇄ completion (§7 `status` row)', () => {
  it('completed and canceled read as completed, new as open', () => {
    expect(completedFromStatus('new')).toBe(false);
    expect(completedFromStatus('completed')).toBe(true);
    expect(completedFromStatus('canceled')).toBe(true);
  });

  it('completed ↔ true, new ↔ false', () => {
    expect(statusFromCompleted(true, null)).toBe('completed');
    expect(statusFromCompleted(false, null)).toBe('new');
    expect(statusFromCompleted(true, undefined)).toBe('completed');
  });

  it('a canceled task that Reminders still shows completed stays canceled', () => {
    expect(statusFromCompleted(true, { completed: true, canceledInToverse: true })).toBe(
      'canceled'
    );
  });

  it('reopened in Reminders, a canceled task becomes new', () => {
    expect(statusFromCompleted(false, { completed: true, canceledInToverse: true })).toBe('new');
  });

  it('a shadow that was not completed does not turn a completion into canceled', () => {
    expect(statusFromCompleted(true, { completed: false, canceledInToverse: false })).toBe(
      'completed'
    );
    expect(statusFromCompleted(true, { completed: true, canceledInToverse: false })).toBe(
      'completed'
    );
  });
});

describe('names and notes (§7 `name`, `notes` rows)', () => {
  it('names are verbatim, apart from an empty title', () => {
    expect(normalizeName('Call dentist')).toBe('Call dentist');
    expect(normalizeName('  padded  ')).toBe('  padded  ');
    expect(normalizeName('')).toBe(EMPTY_REMINDER_TITLE);
    expect(normalizeName('   ')).toBe(EMPTY_REMINDER_TITLE);
    expect(EMPTY_REMINDER_TITLE).toBe('New Reminder');
  });

  it('notes: null ⇄ empty string', () => {
    expect(normalizeNotes(null)).toBe('');
    expect(normalizeNotes('x')).toBe('x');
    expect(notesForReminder('')).toBeNull();
    expect(notesForReminder('x')).toBe('x');
  });
});

describe('deadline alarm date (§7.1)', () => {
  it('is the deadline day in local time, or null', () => {
    expect(deadlineAlarmDateFromTask({ deadline: null })).toBeNull();
    expect(deadlineAlarmDateFromTask({ deadline: new Date(2026, 10, 3) })).toBe('2026-11-03');
  });

  it.each(ZONES)('does not drift in %s', zone => {
    vi.stubEnv('TZ', zone);
    expect(deadlineAlarmDateFromTask({ deadline: new Date(2026, 2, 8, 0, 0) })).toBe('2026-03-08');
    expect(deadlineAlarmDateFromTask({ deadline: new Date(2026, 2, 8, 23, 59) })).toBe(
      '2026-03-08'
    );
  });
});

describe('mirrored fields', () => {
  it('maps a task, on Toverse terms', () => {
    const task = makeTask({
      id: 't1',
      name: 'Plan trip',
      notes: 'Book flights',
      status: 'canceled',
      when: 'upcoming',
      upcomingAt: new Date(2026, 9, 20),
      deadline: new Date(2026, 10, 3)
    });
    expect(mirroredFieldsFromTask(task, 'list-a', '2026-11-03', NOW)).toEqual({
      name: 'Plan trip',
      notes: 'Book flights',
      completed: true,
      canceledInToverse: true,
      due: { date: '2026-10-20' },
      listId: 'list-a',
      deadlineAlarmDate: '2026-11-03'
    });
  });

  it('maps a blank task name to "New Reminder" and a today task to today', () => {
    const fields = mirroredFieldsFromTask(
      makeTask({ id: 't2', name: '', when: 'today' }),
      'list-a',
      null,
      NOW
    );
    expect(fields.name).toBe('New Reminder');
    expect(fields.due).toEqual({ date: '2026-10-04' });
    expect(fields.completed).toBe(false);
    expect(fields.canceledInToverse).toBe(false);
  });

  it('maps a reminder, on Reminders terms: null notes become empty, the time zone is dropped', () => {
    const fields = mirroredFieldsFromReminder(
      makeReminder({
        id: 'r1',
        title: '',
        notes: null,
        completed: true,
        listId: 'list-b',
        due: { date: '2026-10-20', time: '08:15', timeZone: 'Europe/Paris' }
      })
    );
    expect(fields).toEqual({
      name: 'New Reminder',
      notes: '',
      completed: true,
      canceledInToverse: false,
      due: { date: '2026-10-20', time: '08:15' },
      listId: 'list-b',
      deadlineAlarmDate: null
    });
  });

  it('a date-only reminder due has no time key, and no due stays null', () => {
    expect(
      mirroredFieldsFromReminder(makeReminder({ id: 'r2', due: { date: '2026-10-20' } })).due
    ).toStrictEqual({ date: '2026-10-20' });
    expect(mirroredFieldsFromReminder(makeReminder({ id: 'r3', due: null })).due).toBeNull();
  });

  it('a blank task and an untitled reminder map to equal names, so they never flap', () => {
    const task = mirroredFieldsFromTask(makeTask({ id: 't3', name: '' }), 'l', null, NOW);
    const reminder = mirroredFieldsFromReminder(makeReminder({ id: 'r4', title: '' }));
    expect(task.name).toBe(reminder.name);
  });
});
