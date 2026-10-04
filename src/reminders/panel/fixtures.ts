// Sample data for the Apple Reminders section's stories (roadmap R5): a Mac's Reminders lists across two
// accounts, a few reminders for the fake adapter, Toverse projects to pair with, and an activity log. Nothing
// here is imported by the live app.

import { projects as sampleProjects, tasks as sampleTasks } from '../../fixtures/sampleData';
import type { BridgeSettings, LogEntry, ReminderList, ReminderRecord } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import type { ConnectedModel, ProjectOption, SyncPreview } from './viewModel';

/** A fixed "now", so "Synced just now" and the activity times don't depend on when a story runs. */
export const SAMPLE_NOW = new Date('2026-10-04T10:00:00.000Z');

const secondsBefore = (seconds: number) =>
  new Date(SAMPLE_NOW.getTime() - seconds * 1000).toISOString();

export const SAMPLE_LISTS: ReminderList[] = [
  {
    id: 'list-reminders',
    title: 'Reminders',
    color: '#1d9bf6',
    source: 'iCloud',
    isDefault: true,
    allowsModifications: true
  },
  {
    id: 'list-groceries',
    title: 'Groceries',
    color: '#ff9500',
    source: 'iCloud',
    isDefault: false,
    allowsModifications: true
  },
  {
    id: 'list-home',
    title: 'Home',
    color: '#34c759',
    source: 'iCloud',
    isDefault: false,
    allowsModifications: true
  },
  {
    id: 'list-work',
    title: 'Work',
    color: '#af52de',
    source: 'Exchange · dan@northlander.org',
    isDefault: false,
    allowsModifications: true
  },
  {
    id: 'list-family',
    title: 'Family calendar',
    color: '#ff3b30',
    source: 'Subscribed',
    isDefault: false,
    allowsModifications: false
  }
];

export const SAMPLE_PROJECTS: ProjectOption[] = sampleProjects
  .filter(project => project.status === 'new')
  .slice(0, 4)
  .map(project => ({ id: project.id, name: project.name }));

/** The title of a to-do that already exists in Toverse, for the duplicate-detection line of the preview. */
const EXISTING_TASK_TITLE = sampleTasks[0].name;

function reminder(
  id: string,
  listId: string,
  title: string,
  extra: Partial<ReminderRecord> = {}
): ReminderRecord {
  return {
    id,
    externalId: `EXT-${id}`,
    listId,
    title,
    notes: null,
    url: null,
    priority: 0,
    completed: false,
    completionDate: null,
    due: null,
    hasRecurrence: false,
    created: secondsBefore(86_400),
    lastModified: secondsBefore(3_600),
    ...extra
  };
}

export const SAMPLE_REMINDERS: ReminderRecord[] = [
  reminder('rem-1', 'list-reminders', 'Call the dentist'),
  reminder('rem-2', 'list-reminders', 'Renew passport', { due: { date: '2026-10-20' } }),
  reminder('rem-3', 'list-reminders', EXISTING_TASK_TITLE),
  reminder('rem-4', 'list-groceries', 'Oat milk'),
  reminder('rem-5', 'list-groceries', 'Coffee beans'),
  reminder('rem-6', 'list-home', 'Replace furnace filter', { hasRecurrence: true }),
  reminder('rem-7', 'list-home', 'Fix the garden gate'),
  reminder('rem-8', 'list-work', 'Send the quarterly report', { due: { date: '2026-10-09' } }),
  reminder('rem-9', 'list-work', 'Book the offsite venue')
];

export const SAMPLE_TASK_TITLES: string[] = [EXISTING_TASK_TITLE];

export const SAMPLE_SETTINGS: BridgeSettings = {
  ...DEFAULT_SETTINGS,
  enabled: true,
  pairings: [
    { listId: 'list-reminders', listTitle: 'Reminders', target: { kind: 'inbox' } },
    {
      listId: 'list-home',
      listTitle: 'Home',
      target: { kind: 'project', projectId: SAMPLE_PROJECTS[0].id }
    },
    {
      listId: 'list-work',
      listTitle: 'Work',
      target: { kind: 'project', projectId: SAMPLE_PROJECTS[1].id }
    }
  ]
};

export const SAMPLE_LOG: LogEntry[] = [
  {
    at: secondsBefore(40),
    kind: 'import',
    message: 'Added “Call the dentist” to Inbox from Reminders',
    reminderId: 'rem-1'
  },
  {
    at: secondsBefore(600),
    kind: 'import',
    message: 'Completed “Fix the garden gate” from Reminders',
    reminderId: 'rem-7'
  },
  {
    at: secondsBefore(7_200),
    kind: 'conflict',
    message: 'Kept Toverse’s title for “Taxes” (Reminders had “Tax stuff”)'
  },
  {
    at: secondsBefore(90_000),
    kind: 'unlink',
    message: '“Old errand” moved out of a paired list; kept in Toverse and unlinked'
  }
];

export const SAMPLE_PREVIEW: SyncPreview = {
  toToverse: {
    total: 12,
    inbox: 9,
    projects: [{ name: SAMPLE_PROJECTS[0].name, count: 3 }]
  },
  toReminders: { total: 5, lists: [{ name: 'Home', count: 5 }] },
  duplicates: { count: 2, titles: ['Renew passport', 'Buy filters'] },
  repeating: 3
};

/** A section that has been syncing for a while: "Synced just now · 48 to-dos in 3 lists" (§9.2). */
export const SAMPLE_CONNECTED: ConnectedModel = {
  sync: { lastSyncedAt: secondsBefore(5), todoCount: 48, listCount: 3 },
  settings: SAMPLE_SETTINGS,
  log: SAMPLE_LOG,
  repeatingCount: 3
};
