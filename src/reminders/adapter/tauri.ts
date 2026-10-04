// `RemindersAdapter` over the EventKit plugin (REMINDERS_SYNC.md §6.2, roadmap R6): the eight commands are
// `invoke('plugin:reminders|<command>', args)` and the two events arrive through `listen`. The plugin is a
// dumb pipe (§6 rule 2), so this file is a thin translation layer and nothing more:
//
//  - Argument names: Tauri turns the Rust `snake_case` arguments into camelCase keys (`listIds`,
//    `completedAfter`, `upserts`, `ids`, `id`).
//  - The deadline alarm (§7.1): the reconciler emits it as calendar components (`deadlineAlarmDate` +
//    `previousDeadlineAlarmDate` as `YYYY-MM-DD`, `deadlineAlarmTime` as `HH:MM`, local); the plugin takes
//    ISO instants (`models.rs`). This is the one place the TypeScript side builds instants: the local-time
//    `Date` for that day and time, `.toISOString()`.
//  - Absent versus null (`models.rs` `ReminderUpsert`): for `notes`, `url`, `completionDate` and `due`,
//    absent leaves the field alone and `null` clears it, so `undefined` is dropped and `null` is sent as is.
//    The two alarm fields are plain optional strings on the Rust side (a `null` would read as absent), so
//    "clear the alarm" is expressed by sending `previousDeadlineAlarmDate` alone, and "leave the alarms
//    alone" by sending neither.
//  - `unavailable` (macOS < 14, or a non-Apple target running the stub): remembered, so the Settings card
//    can say why.

import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AuthorizationStatus,
  ReminderList,
  ReminderRecord,
  ReminderUpsert,
  RemindersAdapter,
  SavedReminder,
  Unsubscribe
} from '../types';

export const UNAVAILABLE_REASON = 'Requires macOS 14 or later';

const COMMAND_PREFIX = 'plugin:reminders|';
export const CHANGED_EVENT = 'reminders://changed';
export const AUTHORIZATION_CHANGED_EVENT = 'reminders://authorization-changed';

/** The default time of day of a deadline alarm when an upsert names a date but no time (§7.1). */
const DEFAULT_ALARM_TIME = '09:00';

export type InvokeFn = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
export type ListenFn = (
  event: string,
  handler: (event: { payload: unknown }) => void
) => Promise<UnlistenFn>;

export interface TauriRemindersDeps {
  invoke?: InvokeFn;
  listen?: ListenFn;
}

/** The local instant for `date` (`YYYY-MM-DD`) at `time` (`HH:MM`), as an ISO string. */
export function localInstant(date: string, time: string = DEFAULT_ALARM_TIME): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) {
    throw new Error(`Invalid alarm date or time: ${date} ${time}`);
  }
  const [year, month, day] = [Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3])];
  const [hours, minutes] = [Number(timeMatch[1]), Number(timeMatch[2])];
  const instant = new Date(year, month - 1, day, hours, minutes);
  if (Number.isNaN(instant.getTime())) {
    throw new Error(`Invalid alarm date or time: ${date} ${time}`);
  }
  return instant.toISOString();
}

/** What the plugin's `save` takes for one upsert: the alarm components become instants, `deadlineAlarmTime`
 * is consumed, `undefined` fields are dropped and `null` is kept (it clears `notes`, `url`, `completionDate`
 * and `due`). */
export function toPluginUpsert(upsert: ReminderUpsert): Record<string, unknown> {
  const { deadlineAlarmDate, previousDeadlineAlarmDate, deadlineAlarmTime, ...rest } = upsert;
  const wire: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) wire[key] = value;
  }
  const time = deadlineAlarmTime ?? DEFAULT_ALARM_TIME;
  // `null` (clear) is just "no new alarm"; the clear itself is carried by the previous date.
  if (typeof deadlineAlarmDate === 'string') {
    wire.deadlineAlarmDate = localInstant(deadlineAlarmDate, time);
  }
  if (typeof previousDeadlineAlarmDate === 'string') {
    wire.previousDeadlineAlarmDate = localInstant(previousDeadlineAlarmDate, time);
  }
  return wire;
}

function toError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(typeof error === 'string' ? error : JSON.stringify(error));
}

export class TauriRemindersAdapter implements RemindersAdapter {
  private readonly invokeFn: InvokeFn;
  private readonly listenFn: ListenFn;
  private unavailable = false;

  constructor(deps: TauriRemindersDeps = {}) {
    this.invokeFn = deps.invoke ?? (tauriInvoke as InvokeFn);
    this.listenFn = deps.listen ?? (tauriListen as unknown as ListenFn);
  }

  /** Set once the plugin has reported `unavailable`; `undefined` before that and on a working Mac. */
  get unavailableReason(): string | undefined {
    return this.unavailable ? UNAVAILABLE_REASON : undefined;
  }

  async authorizationStatus(): Promise<AuthorizationStatus> {
    return this.remember(await this.call<AuthorizationStatus>('authorization_status'));
  }

  async requestAccess(): Promise<AuthorizationStatus> {
    return this.remember(await this.call<AuthorizationStatus>('request_access'));
  }

  lists(): Promise<ReminderList[]> {
    return this.call<ReminderList[]>('lists');
  }

  fetch(query: { listIds: string[]; completedAfter: string }): Promise<ReminderRecord[]> {
    return this.call<ReminderRecord[]>('fetch', {
      listIds: query.listIds,
      completedAfter: query.completedAfter
    });
  }

  save(upserts: ReminderUpsert[]): Promise<SavedReminder[]> {
    return this.call<SavedReminder[]>('save', { upserts: upserts.map(toPluginUpsert) });
  }

  async remove(ids: string[]): Promise<void> {
    await this.call<void>('remove', { ids });
  }

  async open(id: string): Promise<void> {
    await this.call<void>('open', { id });
  }

  async openPrivacySettings(): Promise<void> {
    await this.call<void>('open_privacy_settings');
  }

  onChanged(callback: () => void): Unsubscribe {
    return this.subscribe(CHANGED_EVENT, () => callback());
  }

  onAuthorizationChanged(callback: (status: AuthorizationStatus) => void): Unsubscribe {
    return this.subscribe(AUTHORIZATION_CHANGED_EVENT, payload => {
      const status = payload as AuthorizationStatus;
      this.remember(status);
      callback(status);
    });
  }

  private remember(status: AuthorizationStatus): AuthorizationStatus {
    this.unavailable = status === 'unavailable';
    return status;
  }

  private async call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    try {
      return (await this.invokeFn(`${COMMAND_PREFIX}${command}`, args)) as T;
    } catch (error) {
      throw toError(error);
    }
  }

  /** `listen` is async but a subscription has to be cancellable at once: an unsubscribe that arrives before
   * the listener is registered cancels it as soon as it is. */
  private subscribe(event: string, handler: (payload: unknown) => void): Unsubscribe {
    let cancelled = false;
    let unlisten: UnlistenFn | null = null;
    this.listenFn(event, ({ payload }) => {
      if (!cancelled) handler(payload);
    }).then(
      fn => {
        if (cancelled) fn();
        else unlisten = fn;
      },
      error => {
        console.warn(`Apple Reminders: could not listen for ${event}`, error);
      }
    );
    return () => {
      cancelled = true;
      unlisten?.();
      unlisten = null;
    };
  }
}
