// In-memory `RemindersAdapter` for unit tests and stories (REMINDERS_SYNC.md §6.1, §12): scripted lists,
// reminders and change events, behaving like the EventKit plugin's JSON contract (§6.2) without a Mac.
//
// What it imitates:
//  - Access gating: `lists`/`fetch`/`save`/`remove` reject unless the status is `fullAccess`.
//  - One `onChanged` per `save`/`remove` batch (the plugin commits once per batch, §6.2). Events are
//    delivered synchronously at the end of the operation, after the state is updated; the real plugin
//    coalesces and delays them (300 ms), which a test that needs it can imitate with fake timers.
//  - iCloud lag: a created reminder's `externalId` can arrive later than its `id` (`externalIdDelayMs`).
//  - `fetch` returns incomplete reminders plus completed ones with `completionDate >= completedAfter` and
//    nothing else: recurrence filtering is the reconciler's job, so `hasRecurrence` records come through.
//  - Alarms (§7.1): each reminder carries a list of alarms as `{ date, time }` components, which the records
//    `fetch` returns don't expose (the bridge never reads alarms back). `save` applies `deadlineAlarmDate` like
//    the plugin should: it finds the bridge's alarm by the exact previous date and `deadlineAlarmTime`, replaces
//    it, never adds a second one at the same instant, and leaves every other alarm alone. Tests seed "user
//    alarms" through `simulateExternalChange` (`draft.alarms`) and assert with `getAlarms`.
//
// Not imitated: due-date or alarm validation, priorities beyond what the record says, and the Reminders
// app's own rules (an empty title staying empty is the fake's choice, `mapping.ts` owns "New Reminder").

import type {
  AuthorizationStatus,
  ReminderList,
  ReminderRecord,
  ReminderUpsert,
  RemindersAdapter,
  SavedReminder,
  Unsubscribe
} from '../types';

export interface FakeRemindersOptions {
  /** Default `fullAccess`, so a test doesn't have to grant access before it can do anything. */
  status?: AuthorizationStatus;
  lists?: ReminderList[];
  reminders?: ReminderRecord[];
  /** What `requestAccess()` resolves to while the status is `notDetermined`. Default `fullAccess`. */
  requestAccessOutcome?: AuthorizationStatus;
  /** 0 (default): `save` assigns and returns the `externalId` at once. Above 0: it is returned as `null`
   * and arrives this many ms later (with a `lastModified` bump and a change event), as with iCloud. */
  externalIdDelayMs?: number;
  /** Clock for `created`/`lastModified`/`completionDate`. Default `new Date()`. */
  now?: () => Date;
  unavailableReason?: string;
}

/** One alarm of a reminder as calendar components (an absolute alarm at `date` + `time`, local). */
export interface FakeAlarm {
  /** `YYYY-MM-DD`. */
  date: string;
  /** `HH:MM`. */
  time: string;
}

/** The alarm time `save` uses when an upsert asks for a deadline alarm without saying when (§7.1). */
export const DEFAULT_ALARM_TIME = '09:00';

/** What `simulateExternalChange` hands its mutator: the live arrays, to push to, splice and edit in place.
 * `alarms` maps a reminder id to its alarms, so a test can add alarms "the user set in Reminders". */
export interface FakeRemindersDraft {
  lists: ReminderList[];
  reminders: ReminderRecord[];
  alarms: Record<string, FakeAlarm[]>;
}

export class FakeRemindersAdapter implements RemindersAdapter {
  readonly unavailableReason?: string;

  /** Mutable on purpose: a test can change what the next `requestAccess()` or `save()` does. */
  requestAccessOutcome: AuthorizationStatus;
  externalIdDelayMs: number;

  /** Every id passed to `open()`, in order. */
  readonly openedIds: string[] = [];
  /** How many times `openPrivacySettings()` was called. */
  openedPrivacySettings = 0;

  private status: AuthorizationStatus;
  private lists_: ReminderList[];
  private reminders: ReminderRecord[];
  private alarms: Record<string, FakeAlarm[]> = {};
  private readonly now: () => Date;
  private nextReminder = 1;
  private nextExternal = 1;
  private readonly changedListeners = new Set<() => void>();
  private readonly authListeners = new Set<(status: AuthorizationStatus) => void>();
  private readonly pendingExternalIds = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(options: FakeRemindersOptions = {}) {
    this.status = options.status ?? 'fullAccess';
    this.lists_ = structuredClone(options.lists ?? []);
    this.reminders = structuredClone(options.reminders ?? []);
    this.requestAccessOutcome = options.requestAccessOutcome ?? 'fullAccess';
    this.externalIdDelayMs = options.externalIdDelayMs ?? 0;
    this.now = options.now ?? (() => new Date());
    this.unavailableReason = options.unavailableReason;
  }

  // --- RemindersAdapter ---

  async authorizationStatus(): Promise<AuthorizationStatus> {
    return this.status;
  }

  async requestAccess(): Promise<AuthorizationStatus> {
    // The system prompt appears once; afterwards the stored decision comes back (§6.2).
    if (this.status === 'notDetermined') {
      this.setStatus(this.requestAccessOutcome);
    }
    return this.status;
  }

  async lists(): Promise<ReminderList[]> {
    this.requireAccess();
    return structuredClone(this.lists_);
  }

  async fetch(query: { listIds: string[]; completedAfter: string }): Promise<ReminderRecord[]> {
    this.requireAccess();
    const after = Date.parse(query.completedAfter);
    if (Number.isNaN(after)) {
      throw new Error(`Invalid completedAfter: ${query.completedAfter}`);
    }
    const listIds = new Set(query.listIds);
    return structuredClone(
      this.reminders.filter(reminder => {
        if (!listIds.has(reminder.listId)) return false;
        if (!reminder.completed) return true;
        return reminder.completionDate !== null && Date.parse(reminder.completionDate) >= after;
      })
    );
  }

  async save(upserts: ReminderUpsert[]): Promise<SavedReminder[]> {
    this.requireAccess();
    // Validate the whole batch first, so a bad upsert doesn't leave half of it applied.
    for (const upsert of upserts) {
      if (upsert.id !== undefined && !this.find(upsert.id)) {
        throw new Error(`No reminder with id ${upsert.id}`);
      }
      if (!this.lists_.some(list => list.id === upsert.listId)) {
        throw new Error(`No reminder list with id ${upsert.listId}`);
      }
    }

    const saved: SavedReminder[] = [];
    for (const upsert of upserts) {
      const existing = upsert.id === undefined ? undefined : this.find(upsert.id);
      const record = existing ?? this.create(upsert);
      if (existing) {
        this.apply(existing, upsert);
      }
      const lagged = !existing && this.externalIdDelayMs > 0;
      if (!existing) {
        if (lagged) {
          this.scheduleExternalId(record.id);
        } else {
          record.externalId = this.newExternalId();
        }
      }
      saved.push({ id: record.id, externalId: record.externalId });
    }
    this.emitChanged();
    return saved;
  }

  async remove(ids: string[]): Promise<void> {
    this.requireAccess();
    const doomed = new Set(ids);
    const before = this.reminders.length;
    this.reminders = this.reminders.filter(reminder => !doomed.has(reminder.id));
    for (const id of ids) {
      this.cancelExternalId(id);
      delete this.alarms[id];
    }
    if (this.reminders.length !== before) {
      this.emitChanged();
    }
  }

  async open(id: string): Promise<void> {
    this.openedIds.push(id);
  }

  async openPrivacySettings(): Promise<void> {
    this.openedPrivacySettings += 1;
  }

  onChanged(callback: () => void): Unsubscribe {
    this.changedListeners.add(callback);
    return () => {
      this.changedListeners.delete(callback);
    };
  }

  onAuthorizationChanged(callback: (status: AuthorizationStatus) => void): Unsubscribe {
    this.authListeners.add(callback);
    return () => {
      this.authListeners.delete(callback);
    };
  }

  // --- Test and story helpers ---

  /** Changes the authorization status as the user would in System Settings, and emits
   * `onAuthorizationChanged` when it differs from the current one. */
  setStatus(status: AuthorizationStatus): void {
    if (status === this.status) return;
    this.status = status;
    for (const listener of [...this.authListeners]) {
      listener(status);
    }
  }

  /** Applies a change as if the Reminders app (or iCloud) did it, then emits `onChanged`. The mutator edits
   * the live arrays in place. Reminders it adds or changes get a fresh `lastModified` unless the mutator set
   * one itself; a reminder it adds without `created` gets one. */
  simulateExternalChange(mutator: (draft: FakeRemindersDraft) => void): void {
    const before = new Map(this.reminders.map(reminder => [reminder.id, JSON.stringify(reminder)]));
    mutator({ lists: this.lists_, reminders: this.reminders, alarms: this.alarms });
    const stamp = this.now().toISOString();
    for (const reminder of this.reminders) {
      const previous = before.get(reminder.id);
      if (previous === undefined) {
        reminder.created ??= stamp;
        reminder.lastModified ??= stamp;
      } else if (previous !== JSON.stringify(reminder)) {
        // Only bump when the mutator left `lastModified` alone.
        if (JSON.parse(previous).lastModified === reminder.lastModified) {
          reminder.lastModified = stamp;
        }
      }
    }
    this.emitChanged();
  }

  /** A copy of one reminder, or `undefined` once it's gone. */
  getReminder(id: string): ReminderRecord | undefined {
    const found = this.find(id);
    return found ? structuredClone(found) : undefined;
  }

  /** A copy of one reminder's alarms (empty when it has none or is gone). */
  getAlarms(id: string): FakeAlarm[] {
    return structuredClone(this.alarms[id] ?? []);
  }

  /** A copy of every reminder in every list (no completion or recurrence filtering). */
  all(): ReminderRecord[] {
    return structuredClone(this.reminders);
  }

  /** Delivers every `externalId` still waiting on `externalIdDelayMs` right now, emitting one change event
   * if any arrived. For tests that don't use fake timers. */
  flushExternalIds(): void {
    const ids = [...this.pendingExternalIds.keys()];
    for (const id of ids) {
      clearTimeout(this.pendingExternalIds.get(id));
      this.pendingExternalIds.delete(id);
      this.assignExternalId(id);
    }
    if (ids.length > 0) {
      this.emitChanged();
    }
  }

  /** Cancels pending `externalId` timers (call from a test's `afterEach` when delays are in use). */
  dispose(): void {
    for (const timer of this.pendingExternalIds.values()) {
      clearTimeout(timer);
    }
    this.pendingExternalIds.clear();
  }

  // --- Internals ---

  private requireAccess(): void {
    if (this.status !== 'fullAccess') {
      throw new Error(`Reminders access is not granted (status: ${this.status})`);
    }
  }

  private find(id: string): ReminderRecord | undefined {
    return this.reminders.find(reminder => reminder.id === id);
  }

  /** UUID-shaped like EventKit's identifiers, but deterministic so tests can predict them. */
  private newReminderId(): string {
    const n = String(this.nextReminder++).padStart(12, '0');
    return `00000000-0000-4000-8000-${n}`;
  }

  private newExternalId(): string {
    return `EXT-${String(this.nextExternal++).padStart(6, '0')}`;
  }

  private create(upsert: ReminderUpsert): ReminderRecord {
    const stamp = this.now().toISOString();
    const record: ReminderRecord = {
      id: this.newReminderId(),
      externalId: null,
      listId: upsert.listId,
      title: '',
      notes: null,
      url: null,
      priority: 0,
      completed: false,
      completionDate: null,
      due: null,
      hasRecurrence: false,
      created: stamp,
      lastModified: stamp
    };
    this.reminders.push(record);
    this.apply(record, upsert);
    return record;
  }

  /** Writes only the fields `upsert` carries (§6.2: absent fields are left untouched). */
  private apply(record: ReminderRecord, upsert: ReminderUpsert): void {
    record.listId = upsert.listId;
    if (upsert.title !== undefined) record.title = upsert.title;
    if (upsert.notes !== undefined) record.notes = upsert.notes;
    if (upsert.url !== undefined) record.url = upsert.url;
    if (upsert.priority !== undefined) record.priority = upsert.priority;
    if (upsert.due !== undefined) record.due = structuredClone(upsert.due);
    if (upsert.completed !== undefined) {
      record.completed = upsert.completed;
      record.completionDate = upsert.completed
        ? (upsert.completionDate ?? record.completionDate ?? this.now().toISOString())
        : null;
    } else if (upsert.completionDate !== undefined && record.completed) {
      record.completionDate = upsert.completionDate;
    }
    this.applyAlarm(record.id, upsert);
    record.lastModified = this.now().toISOString();
  }

  /** §7.1: replace the alarm at `previousDeadlineAlarmDate`, ensure one at `deadlineAlarmDate`. */
  private applyAlarm(id: string, upsert: ReminderUpsert): void {
    if (upsert.deadlineAlarmDate === undefined) return;
    const time = upsert.deadlineAlarmTime ?? DEFAULT_ALARM_TIME;
    let alarms = this.alarms[id] ?? [];
    const previous = upsert.previousDeadlineAlarmDate;
    if (previous) {
      alarms = alarms.filter(alarm => !(alarm.date === previous && alarm.time === time));
    }
    if (upsert.deadlineAlarmDate !== null) {
      const date = upsert.deadlineAlarmDate;
      if (!alarms.some(alarm => alarm.date === date && alarm.time === time)) {
        alarms = [...alarms, { date, time }];
      }
    }
    if (alarms.length > 0) {
      this.alarms[id] = alarms;
    } else {
      delete this.alarms[id];
    }
  }

  private scheduleExternalId(id: string): void {
    const timer = setTimeout(() => {
      this.pendingExternalIds.delete(id);
      if (this.assignExternalId(id)) {
        this.emitChanged();
      }
    }, this.externalIdDelayMs);
    this.pendingExternalIds.set(id, timer);
  }

  private cancelExternalId(id: string): void {
    const timer = this.pendingExternalIds.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.pendingExternalIds.delete(id);
    }
  }

  private assignExternalId(id: string): boolean {
    const record = this.find(id);
    if (!record || record.externalId !== null) return false;
    record.externalId = this.newExternalId();
    record.lastModified = this.now().toISOString();
    return true;
  }

  private emitChanged(): void {
    for (const listener of [...this.changedListeners]) {
      listener();
    }
  }
}
