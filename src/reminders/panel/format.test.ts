import { describe, expect, it } from 'vitest';
import { formatAgo, isValidTime, joinList, plural } from './format';

const NOW = new Date('2026-10-04T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

describe('formatAgo', () => {
  it('says "just now" under a minute and for times in the future', () => {
    expect(formatAgo(ago(5_000), NOW)).toBe('just now');
    expect(formatAgo(ago(-30_000), NOW)).toBe('just now');
  });

  it('counts minutes, hours and days', () => {
    expect(formatAgo(ago(60_000), NOW)).toBe('1 minute ago');
    expect(formatAgo(ago(5 * 60_000), NOW)).toBe('5 minutes ago');
    expect(formatAgo(ago(3 * 3_600_000), NOW)).toBe('3 hours ago');
    expect(formatAgo(ago(30 * 3_600_000), NOW)).toBe('yesterday');
    expect(formatAgo(ago(3 * 86_400_000), NOW)).toBe('3 days ago');
  });

  it('returns an empty string for an unparseable instant', () => {
    expect(formatAgo('not a date', NOW)).toBe('');
  });
});

describe('plural', () => {
  it('only adds the s away from one', () => {
    expect(plural(1, 'to-do')).toBe('1 to-do');
    expect(plural(0, 'to-do')).toBe('0 to-dos');
    expect(plural(2, 'repeating reminder')).toBe('2 repeating reminders');
  });
});

describe('joinList', () => {
  it('joins with commas and "and"', () => {
    expect(joinList([])).toBe('');
    expect(joinList(['a'])).toBe('a');
    expect(joinList(['a', 'b'])).toBe('a and b');
    expect(joinList(['a', 'b', 'c'])).toBe('a, b and c');
  });
});

describe('isValidTime', () => {
  it('accepts HH:MM only', () => {
    expect(isValidTime('09:00')).toBe(true);
    expect(isValidTime('23:59')).toBe(true);
    expect(isValidTime('24:00')).toBe(false);
    expect(isValidTime('9:00')).toBe(false);
    expect(isValidTime('')).toBe(false);
  });
});
