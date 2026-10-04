// The known feature flags (FEATURE_FLAGS.md §3). Each entry's `default` is the code default used before
// the first fetch, in local mode (`VITE_SYNC=local`), and for any key the server doesn't have (F1's
// `feature_flags`/`user_feature_flags` collections are the source of truth for everything else).
//
// Add a flag here (default `false`) and seed it in a Go migration (backend/migrations/) before guarding
// any UI with it — see FEATURE_FLAGS.md §6 (Lifecycle).

export interface FlagDefinition {
  /** What the app uses before the first fetch, in local mode, and for a key the server doesn't have. */
  default: boolean;
  /** What the flag guards and when it can be removed. Shown alongside the flag in the dev panel (F3)
   * and the Storybook toolbar control (FF5). */
  description: string;
  /** Whether this flag may appear on the "Ways of working" Settings section (F6/F7, FF7). The
   * server's `feature_flags.userOptIn` is the real source of truth once F4's PocketBase source is
   * live — this is the fallback used before the first fetch, in local mode, and in Storybook. */
  userOptIn?: boolean;
  /** User-facing name for "Ways of working" (F7). Required when `userOptIn` is true; falls back to
   * the server's `feature_flags.title` once available. */
  title?: string;
  /** User-facing paragraph for "Ways of working" (F7). Required when `userOptIn` is true; falls back
   * to the server's `feature_flags.details` once available. */
  details?: string;
}

export const registry = {
  'view.kanban': {
    default: false,
    description: 'The Kanban board view (Epic K) — a multi-column alternative to the task list.',
    userOptIn: true,
    title: 'Board view',
    details:
      'See your to-dos as columns (Inbox, Today, Upcoming, Anytime, Someday and Done) and drag ' +
      'them between columns to reschedule. A quick way to plan your week at a glance.'
  },
  'view.eisenhower': {
    default: false,
    description: 'The Eisenhower matrix view (Epic E) — urgency/importance quadrants.',
    userOptIn: true,
    title: 'Priority matrix',
    details:
      'Sort your to-dos into a grid by urgency and importance, so the ones that are both stand out ' +
      'from the ones that are neither. Good for a quick gut-check on where to spend today.'
  },
  'integration.appleReminders': {
    default: false,
    description:
      'Two-way sync with the Apple Reminders app through EventKit (Epic R, REMINDERS_SYNC.md). ' +
      'Guards the Settings section, the bridge and the per-task badge; the connection itself is per Mac.',
    userOptIn: true,
    title: 'Apple Reminders',
    details:
      'Capture with Siri and get notified by Reminders. To-dos in the lists you choose stay in step ' +
      'both ways. Available in the Mac app on macOS 14 or later.'
  }
} as const satisfies Record<string, FlagDefinition>;

export type FlagKey = keyof typeof registry;

export const flagKeys = Object.keys(registry) as FlagKey[];
