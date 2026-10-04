// The view model of the Settings → Apple Reminders section (roadmap R5, REMINDERS_SYNC.md §9). The section is
// presentational: it renders whatever `AppleRemindersView` it is handed and reports intent through
// `AppleRemindersCallbacks`. R6 builds the view from the real bridge status and `linkStore`; the stories build it
// from sample data (or from `useAppleRemindersMockup` over a `FakeRemindersAdapter`).

import type { BridgeSettings, LogEntry, Pairing, PairingTarget, ReminderList } from '../types';

/** A Toverse project a list can be paired with. */
export interface ProjectOption {
  id: string;
  name: string;
}

/** What a ticked list is paired with in the picker: Inbox, an existing project, or a project the bridge creates
 * with the list's name when syncing starts (§9.1 step 3). `PairingTarget` has no "new" because by the time a
 * pairing is persisted the project exists. */
export type PairingChoice = PairingTarget | { kind: 'newProject' };

/** One ticked list in the picker. */
export interface ListSelection {
  listId: string;
  target: PairingChoice;
}

/** The four lines of the first-sync preview (§9.3), from `reconcile()` with `dryRun: true`. */
export interface SyncPreview {
  /** Reminders that will become to-dos: how many in all, how many land in Inbox, and per project. */
  toToverse: { total: number; inbox: number; projects: { name: string; count: number }[] };
  /** To-dos that will become reminders, per Reminders list. `null` while "Send to-dos to Reminders" is off. */
  toReminders: { total: number; lists: { name: string; count: number }[] } | null;
  /** Pairs that look like the same item and will be linked, not duplicated. `titles` may be a sample. */
  duplicates: { count: number; titles: string[] };
  /** Repeating reminders, which stay in Reminders only. */
  repeating: number;
}

/** The status line of a connected section (§9.2). */
export interface SyncStatus {
  /** ISO instant of the last completed run; `null` before the first one, which reads "Waiting for Reminders…". */
  lastSyncedAt: string | null;
  /** To-dos linked to reminders. */
  todoCount: number;
  /** Paired lists. */
  listCount: number;
  /** A run is in flight: the line reads "Syncing…" and **Sync now** is disabled. */
  syncing?: boolean;
}

/** Records the bridge couldn't write; they stay dirty and retry on the next run (§9.6). */
export interface SaveError {
  count: number;
  message: string;
}

/** What the connected states (`syncing`, `paused`, `revoked`) show below the status line. */
export interface ConnectedModel {
  /** The status line's numbers (named `sync` because `status` is the view's discriminant). */
  sync: SyncStatus;
  settings: BridgeSettings;
  /** Newest first. */
  log: LogEntry[];
  /** Repeating reminders in paired lists: "N repeating reminders stay in Reminders only". */
  repeatingCount: number;
  saveError?: SaveError;
}

export type AppleRemindersView =
  /** Web build or macOS < 14 (§9.1 step 1): a card, no controls. `reason` is the adapter's `unavailableReason`. */
  | { status: 'unsupported'; reason?: string }
  | { status: 'disconnected' }
  | { status: 'denied' }
  | { status: 'restricted' }
  | {
      status: 'choosing';
      lists: ReminderList[];
      selections: ListSelection[];
      /** The outbound switch and the deadline alarm time sit beside the list picker (§9.1 step 3). */
      settings: BridgeSettings;
    }
  | { status: 'preview'; preview: SyncPreview }
  | ({ status: 'syncing' } & ConnectedModel)
  | ({ status: 'paused' } & ConnectedModel)
  /** Access turned off in System Settings (§9.6): links kept, sync paused. */
  | ({ status: 'revoked' } & ConnectedModel)
  /** Another device holds the bridge lock (§8.7): shows who, with **Take over**. */
  | { status: 'elsewhere'; deviceName: string };

export type AppleRemindersStatus = AppleRemindersView['status'];

export interface AppleRemindersCallbacks {
  /** **Connect to Reminders**: triggers the system prompt. */
  onConnect(): void;
  /** **Open System Settings** (denied, restricted and revoked). */
  onOpenPrivacySettings(): void;
  /** The ticked lists or one of their targets changed. */
  onPairingsChange(selections: ListSelection[]): void;
  /** **Continue** from the list picker to the preview. */
  onContinue(): void;
  /** **Start syncing** from the preview. */
  onStart(): void;
  /** **Change lists**: back to the picker, from the preview or from a connected state. */
  onChangeLists(): void;
  onSyncNow(): void;
  onSettingsChange(change: Partial<BridgeSettings>): void;
  onPause(): void;
  onResume(): void;
  /** `keepReminders: true` leaves the mirrored reminders as they are; `false` removes the ones Toverse created.
   * Either way no Toverse to-do is removed (§9.2). */
  onDisconnect(keepReminders: boolean): void;
  /** **Take over** the bridge from the other device. */
  onTakeOver(): void;
  /** Opens one reminder in the Reminders app (an activity line's link). */
  onOpenReminder(reminderId: string): void;
}

/** The pre-ticked starting point of the picker (§9.1 step 3): the default list, paired with Inbox. */
export function defaultSelections(lists: ReminderList[]): ListSelection[] {
  const first = lists.find(list => list.isDefault && list.allowsModifications);
  return first ? [{ listId: first.id, target: { kind: 'inbox' } }] : [];
}

/** The persisted pairing for a selection, once its project exists. `createProject` returns the id of the
 * project it made for a `newProject` choice (R6 supplies a real one; the mockup hook invents one). */
export function toPairings(
  lists: ReminderList[],
  selections: ListSelection[],
  createProject: (name: string) => string
): Pairing[] {
  return selections.flatMap(selection => {
    const list = lists.find(candidate => candidate.id === selection.listId);
    if (!list) return [];
    const target: PairingTarget =
      selection.target.kind === 'newProject'
        ? { kind: 'project', projectId: createProject(list.title) }
        : selection.target;
    return [{ listId: list.id, listTitle: list.title, target }];
  });
}
