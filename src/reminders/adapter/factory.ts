// Picks the Reminders adapter for the platform (roadmap R6): the EventKit plugin inside the Tauri shell, and
// everywhere else (a browser tab, Storybook) the unavailable adapter, whose status is `unavailable` with a
// reason the Settings card shows (REMINDERS_SYNC.md §9.1 step 1). `isTauri()` is a synchronous capability
// check that is safe in a plain browser, the same one `src/sync/storage/factory.ts` uses.

import { isTauri } from '@tauri-apps/api/core';
import type { RemindersAdapter } from '../types';
import { TauriRemindersAdapter } from './tauri';
import { DEFAULT_UNAVAILABLE_REASON, UnavailableRemindersAdapter } from './unavailable';

export function createRemindersAdapter(): RemindersAdapter {
  if (isTauri()) return new TauriRemindersAdapter();
  return new UnavailableRemindersAdapter(DEFAULT_UNAVAILABLE_REASON);
}
