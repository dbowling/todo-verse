import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, EMPTY_USER_SETTINGS, resolvePreferences } from './preferences';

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
