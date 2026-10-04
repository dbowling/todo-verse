// The one place that knows preference defaults (PREFERENCES.md PE2). The server stores nothing for a
// preference the user never touched, and the client stores `null` for it; everything that reads a
// preference goes through `resolvePreferences`.

import { startOfWeek } from 'date-fns';
import type { UrgencyWindow, UserSettings, Weekday } from './types';

/** Fully resolved preferences: no `null`s, defaults applied. */
export interface Preferences {
  weekStartsOn: Weekday;
  urgencyWindow: UrgencyWindow;
}

/** Monday-first weeks, and "urgent" means due today (or overdue). */
export const DEFAULT_PREFERENCES: Preferences = {
  weekStartsOn: 1,
  urgencyWindow: 1
};

/** Settings with every preference unset, for fixtures, new users and snapshots that predate settings. */
export const EMPTY_USER_SETTINGS: UserSettings = {
  weekStartsOn: null,
  urgencyWindow: null
};

export function resolvePreferences(settings: UserSettings): Preferences {
  return {
    weekStartsOn: settings.weekStartsOn ?? DEFAULT_PREFERENCES.weekStartsOn,
    urgencyWindow: settings.urgencyWindow ?? DEFAULT_PREFERENCES.urgencyWindow
  };
}

/** The first moment of the week containing `date`, given the day the user's week starts on (PREFERENCES.md
 * PR7). The one helper for "the start of this week": the calendar grid and (O10) the check-in row use it.
 * `date`'s time of day is dropped; the result is local midnight. */
export function startOfUserWeek(date: Date, weekStartsOn: Weekday): Date {
  return startOfWeek(date, { weekStartsOn });
}
