import type { FlagValues } from '../evaluate';

// In-memory sample values (F2 mockup): matches the seeds (`view.kanban`, `view.eisenhower` and
// `integration.appleReminders`, all off, no per-user overrides). Used by Storybook's global decorator and by tests that need a source
// without a real backend. F4 replaces this with a fetch from PocketBase; nothing here talks to a network.

export const memorySystemFlags: FlagValues = {
  'view.kanban': false,
  'view.eisenhower': false,
  'integration.appleReminders': false
};

export const memoryUserFlags: FlagValues = {};
