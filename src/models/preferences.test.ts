import { differenceInCalendarDays } from 'date-fns';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  EMPTY_USER_SETTINGS,
  resolvePreferences,
  startOfUserWeek
} from './preferences';

describe('resolvePreferences', () => {
  it('applies the defaults to unset preferences: Monday, due today', () => {
    expect(resolvePreferences(EMPTY_USER_SETTINGS)).toEqual({ weekStartsOn: 1, urgencyWindow: 1 });
    expect(resolvePreferences(EMPTY_USER_SETTINGS)).toEqual(DEFAULT_PREFERENCES);
  });

  it('keeps a set preference, including Sunday (0), which is falsy', () => {
    expect(resolvePreferences({ weekStartsOn: 0, urgencyWindow: null }).weekStartsOn).toBe(0);
    expect(resolvePreferences({ weekStartsOn: 6, urgencyWindow: 7 })).toEqual({
      weekStartsOn: 6,
      urgencyWindow: 7
    });
  });

  it('resolves each preference independently', () => {
    expect(resolvePreferences({ weekStartsOn: null, urgencyWindow: 3 })).toEqual({
      weekStartsOn: 1,
      urgencyWindow: 3
    });
  });
});

describe('startOfUserWeek', () => {
  // 2026-10-07 is a Wednesday.
  const wednesday = new Date(2026, 9, 7, 15, 30);

  it('Monday-first: the Monday on or before the date, at local midnight', () => {
    expect(startOfUserWeek(wednesday, 1)).toEqual(new Date(2026, 9, 5));
  });

  it('Sunday-first: the Sunday on or before the date', () => {
    expect(startOfUserWeek(wednesday, 0)).toEqual(new Date(2026, 9, 4));
  });

  it('a date that is itself the first day stays on it', () => {
    expect(startOfUserWeek(new Date(2026, 9, 5, 23, 59), 1)).toEqual(new Date(2026, 9, 5));
  });

  it('the day before the first day belongs to the previous week', () => {
    // Sunday 2026-10-04 with a Monday-first week: the week began Monday 2026-09-28.
    expect(startOfUserWeek(new Date(2026, 9, 4), 1)).toEqual(new Date(2026, 8, 28));
  });

  it('every weekday start lands on that weekday, no more than 6 days back', () => {
    for (const start of [0, 1, 2, 3, 4, 5, 6] as const) {
      const result = startOfUserWeek(wednesday, start);
      expect(result.getDay()).toBe(start);
      const daysBack = differenceInCalendarDays(wednesday, result);
      expect(daysBack).toBeGreaterThanOrEqual(0);
      expect(daysBack).toBeLessThanOrEqual(6);
    }
  });
});
