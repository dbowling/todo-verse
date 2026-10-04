// The TypeScript side of the Apple Reminders bridge (roadmap Epic R, REMINDERS_SYNC.md): the contract with the
// native EventKit adapter (§6.2), the persisted link/shadow/settings shapes (§8.1, §10) and their defaults.
// Everything here is plain JSON so it crosses the Tauri IPC boundary and the `KeyValueStore` unchanged. No
// logic lives in this file beyond `DEFAULT_SETTINGS`; mapping and merge rules are `mapping.ts`/`reconcile.ts`
// (R4), and the native plugin is a dumb pipe (REMINDERS_SYNC §6 rule 2).

// --- Adapter contract (REMINDERS_SYNC §6.2) -------------------------------------------------------------

/** The EventKit authorization state (§6.2 `authorization_status`). `unavailable` means macOS < 14, the web
 * build or any non-Apple target: there is nothing to ask the user for. */
export type AuthorizationStatus =
  'notDetermined' | 'denied' | 'restricted' | 'fullAccess' | 'unavailable';

/** One Reminders list (an `EKCalendar` of entity type reminder), §6.2 `lists()`. */
export interface ReminderList {
  id: string;
  title: string;
  color: string | null;
  /** The account the list lives in (iCloud, Exchange, "On My Mac"…), so lists of different sources look
   * different in the picker (§9.1 step 3). */
  source: string;
  isDefault: boolean;
  /** `false` for read-only lists (subscribed, some Exchange lists): they can't be paired (§9.1 step 3). */
  allowsModifications: boolean;
}

/** One reminder as the plugin reports it, §6.2 `fetch()`. */
export interface ReminderRecord {
  /** `calendarItemIdentifier`: device-local. */
  id: string;
  /** `calendarItemExternalIdentifier`: iCloud-wide, may lag after a save. */
  externalId: string | null;
  listId: string;
  title: string;
  notes: string | null;
  url: string | null;
  priority: 0 | 1 | 5 | 9;
  completed: boolean;
  /** ISO instant. */
  completionDate: string | null;
  /** Calendar components, never an instant (§6.2 "Dates"): an all-day reminder has a `date` and no `time`,
   * and converting it to UTC midnight would shift it by a day in half the world. `date` is `YYYY-MM-DD`,
   * `time` is `HH:MM`. */
  due: { date: string; time?: string; timeZone?: string } | null;
  /** Repeating reminders are skipped by the reconciler (§7, R13); the adapter still reports them. */
  hasRecurrence: boolean;
  created: string | null;
  lastModified: string | null;
}

/** What `save()` accepts (§6.2): no `id` creates, an `id` updates. Absent fields are left untouched, so
 * priority, url, location and foreign alarms survive round trips (§7). */
export type ReminderUpsert = Partial<
  Omit<ReminderRecord, 'externalId' | 'created' | 'lastModified' | 'hasRecurrence'>
> & {
  id?: string;
  listId: string;
  /** The Toverse deadline's alarm (§7.1). `undefined` leaves the reminder's alarms alone. A date
   * (`YYYY-MM-DD`) means "ensure exactly one bridge alarm at this local date and `deadlineAlarmTime`": the
   * plugin adds it unless an alarm at exactly that instant exists, after removing the one at
   * `previousDeadlineAlarmDate`. `null` removes the bridge alarm (the one at `previousDeadlineAlarmDate`).
   * Calendar components rather than an instant, like `due`: the native side builds the absolute date in the
   * user's time zone. Alarms the user added are never touched, and no alarm is ever read back. */
  deadlineAlarmDate?: string | null;
  /** The alarm date the bridge last wrote (the shadow's `deadlineAlarmDate`): how the plugin finds *its*
   * alarm among the user's (§7.1). */
  previousDeadlineAlarmDate?: string | null;
  /** `HH:MM` local time of day for the alarm (`settings.deadlineAlarmTime`). Default `09:00`. */
  deadlineAlarmTime?: string;
};

/** What `save()` returns for each upsert, in order (§6.2). */
export interface SavedReminder {
  id: string;
  externalId: string | null;
}

export type Unsubscribe = () => void;

/** The eight commands and two events of the EventKit plugin (§6.2), as the reconciler and bridge see them.
 * Implemented by the Tauri adapter (R6), `FakeRemindersAdapter` (tests, stories) and
 * `UnavailableRemindersAdapter` (web and unsupported platforms). */
export interface RemindersAdapter {
  /** Why the adapter can't work, when `authorizationStatus()` is `'unavailable'` (shown in the section's
   * unsupported-platform card, §9.1 step 1). */
  readonly unavailableReason?: string;

  authorizationStatus(): Promise<AuthorizationStatus>;
  /** Triggers the system prompt once; afterwards returns the stored decision. */
  requestAccess(): Promise<AuthorizationStatus>;
  lists(): Promise<ReminderList[]>;
  /** Incomplete reminders in `listIds`, plus completed ones whose `completionDate` is at or after
   * `completedAfter` (an ISO instant), which bounds the Logbook-side work. */
  fetch(query: { listIds: string[]; completedAfter: string }): Promise<ReminderRecord[]>;
  /** One batch is one commit, so EventKit emits one change notification. */
  save(upserts: ReminderUpsert[]): Promise<SavedReminder[]>;
  remove(ids: string[]): Promise<void>;
  /** Opens the reminder in the Reminders app (falls back to activating it). */
  open(id: string): Promise<void>;
  openPrivacySettings(): Promise<void>;

  /** `reminders://changed`: the EventKit database changed (a local edit or an iCloud arrival). Carries no
   * payload because EventKit gives none. */
  onChanged(callback: () => void): Unsubscribe;
  /** `reminders://authorization-changed`: the status differs from the last one reported. */
  onAuthorizationChanged(callback: (status: AuthorizationStatus) => void): Unsubscribe;
}

// --- Persisted state (REMINDERS_SYNC §10) ----------------------------------------------------------------

/** Where a paired Reminders list's reminders land in Toverse. */
export type PairingTarget = { kind: 'inbox' } | { kind: 'project'; projectId: string };

/** A chosen Reminders list and its Toverse side (§10). `listTitle` is kept so the row can show both names
 * after either side is renamed (§7, `Project (name)`). */
export interface Pairing {
  listId: string;
  listTitle: string;
  target: PairingTarget;
}

/** The mapping between one task and one reminder (§8.1, §10). A link is `retired` when its reminder went
 * away or moved to an unpaired list (§7, §8.4): it is kept so moving the reminder back re-links by
 * `externalId` instead of creating a duplicate. */
export interface Link {
  taskId: string;
  reminderId: string;
  externalId: string | null;
  listId: string;
  retired: boolean;
  /** Why the link was retired, so the reconciler can tell "the task left the paired lists, the reminder is
   * waiting elsewhere" (`unpaired`, the default when absent: re-link if it comes back, never create a
   * duplicate) from "the reminder or the task was deleted" (`deleted`: a restored task starts fresh with a
   * new reminder, §8.4). */
  retiredReason?: 'deleted' | 'unpaired';
  /** Which side the pair started on (R6): `toverse` when the bridge created the reminder for a to-do,
   * `reminders` when it imported the to-do from a reminder. Absent for a pair matched between two existing
   * items (first-sync twins) and for links written before R6. "Disconnect, remove the reminders Toverse
   * created" removes exactly the active `toverse` ones (§9.2). */
  origin?: 'toverse' | 'reminders';
}

export type DeleteBehavior = 'remove' | 'complete';

/** The bridge's per-device settings (§10). */
export interface BridgeSettings {
  schemaVersion: number;
  /** The connection itself, on or off; separate from the `integration.appleReminders` flag (§9.1). */
  enabled: boolean;
  /** "Send to-dos to Reminders": off by default, because import ships and soaks first (§4). */
  outbound: boolean;
  /** What a Toverse trash does to the reminder (§7 `isDeleted`, R12): delete it, or complete it instead. */
  deleteBehavior: DeleteBehavior;
  /** `HH:MM` local: when the deadline alarm fires on the deadline's date (§7.1, R11). */
  deadlineAlarmTime: string;
  pairings: Pairing[];
  /** How far back `fetch()` looks for completed reminders (§6.2 `completedAfter`). */
  completedWindowDays: number;
  /** **Pause** (§9.2): links kept, nothing syncs until resumed. Optional so a settings value written before
   * R6 (or `DEFAULT_SETTINGS`) means "not paused"; persisted so a relaunch doesn't silently resume. */
  paused?: boolean;
}

/** The values of every mirrored field as last written or read by the bridge (§8.1 `shadow`). Merging a field
 * is a three-way comparison of Toverse, Reminders and this (§8.3). */
export interface MirroredFields {
  name: string;
  notes: string;
  /** Completed on either side's terms (Toverse `completed` or `canceled`, Reminders `isCompleted`). */
  completed: boolean;
  /** The Toverse side was `canceled`, which Reminders can only show as completed (§7 `status`, lossy): the
   * reverse pass must not flip it to `completed`. */
  canceledInToverse: boolean;
  /** The one scheduled date shared by `when`/`upcomingAt` and the due date, merged as one field (§8.3). */
  due: { date: string; time?: string } | null;
  listId: string;
  /** The date (`YYYY-MM-DD`) of the deadline alarm the bridge last wrote, so it can find its own alarm and
   * leave the user's alone (§7.1). */
  deadlineAlarmDate: string | null;
}

/** Keyed by Toverse task id (§8.1). */
export type Shadow = Record<string, MirroredFields>;

export type LogKind = 'info' | 'import' | 'export' | 'conflict' | 'unlink' | 'error';

/** One line of the Settings "Recent activity" list (§9.2). */
export interface LogEntry {
  /** ISO instant. */
  at: string;
  kind: LogKind;
  message: string;
  taskId?: string;
  reminderId?: string;
}

export const SETTINGS_SCHEMA_VERSION = 1;

/** Fresh settings: disconnected, import-only, 09:00 deadline alarms, 30 days of completed reminders. A value
 * to copy (`{ ...DEFAULT_SETTINGS }`), not to mutate. */
export const DEFAULT_SETTINGS: Readonly<BridgeSettings> = Object.freeze({
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  enabled: false,
  outbound: false,
  deleteBehavior: 'remove',
  deadlineAlarmTime: '09:00',
  pairings: [],
  completedWindowDays: 30
});
