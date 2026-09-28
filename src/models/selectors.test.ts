import { addDays, endOfDay, startOfDay, subDays } from 'date-fns';
import { describe, expect, it } from 'vitest';
import { isUrgent } from './selectors';

// E4 (VIEWS_SPEC.md §2.1, EM1/EM2): urgency is derived from `deadline` and the end of today.
const now = new Date(2026, 8, 28, 10, 30);

describe('isUrgent (EM1, EM2)', () => {
  it('is false without a deadline', () => {
    expect(isUrgent({ deadline: null }, now)).toBe(false);
  });

  it('is true for a deadline today, at any time of day', () => {
    expect(isUrgent({ deadline: startOfDay(now) }, now)).toBe(true);
    expect(isUrgent({ deadline: now }, now)).toBe(true);
    expect(isUrgent({ deadline: endOfDay(now) }, now)).toBe(true);
  });

  it('is true for overdue deadlines', () => {
    expect(isUrgent({ deadline: subDays(now, 4) }, now)).toBe(true);
    expect(isUrgent({ deadline: subDays(startOfDay(now), 1) }, now)).toBe(true);
  });

  it('is false from the start of tomorrow on (the window ends with today)', () => {
    expect(isUrgent({ deadline: startOfDay(addDays(now, 1)) }, now)).toBe(false);
    expect(isUrgent({ deadline: addDays(now, 30) }, now)).toBe(false);
  });

  it('moves with `now`: tomorrow is urgent once tomorrow is today', () => {
    const tomorrow = startOfDay(addDays(now, 1));
    expect(isUrgent({ deadline: tomorrow }, now)).toBe(false);
    expect(isUrgent({ deadline: tomorrow }, addDays(now, 1))).toBe(true);
  });
});
