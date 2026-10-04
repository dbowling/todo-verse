// `TauriRemindersAdapter` against a mocked `invoke`/`listen` (no Tauri runtime in the unit project): the
// command and argument names (REMINDERS_SYNC §6.2), the alarm-field conversion from calendar components to
// local ISO instants (§7.1) and the absent-versus-null semantics of `models.rs`.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReminderUpsert } from '../types';
import {
  TauriRemindersAdapter,
  UNAVAILABLE_REASON,
  localInstant,
  toPluginUpsert,
  type InvokeFn,
  type ListenFn
} from './tauri';

function setup(responses: Record<string, unknown> = {}) {
  const calls: Array<{ command: string; args: Record<string, unknown> | undefined }> = [];
  const invoke = vi.fn<InvokeFn>(async (command, args) => {
    calls.push({ command, args });
    const name = command.replace('plugin:reminders|', '');
    const response = responses[name];
    if (response instanceof Error) throw response;
    return response;
  });
  const handlers = new Map<string, (event: { payload: unknown }) => void>();
  const unlisten = vi.fn();
  const listen = vi.fn<ListenFn>(async (event, handler) => {
    handlers.set(event, handler);
    return unlisten;
  });
  const adapter = new TauriRemindersAdapter({ invoke, listen });
  return { adapter, invoke, listen, calls, handlers, unlisten };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('commands and argument names', () => {
  it('maps each method onto its plugin command with camelCase argument keys', async () => {
    const { adapter, calls } = setup({
      authorization_status: 'fullAccess',
      request_access: 'fullAccess',
      lists: [],
      fetch: [],
      save: [{ id: 'r1', externalId: 'e1' }]
    });

    await adapter.authorizationStatus();
    await adapter.requestAccess();
    await adapter.lists();
    await adapter.fetch({ listIds: ['a', 'b'], completedAfter: '2026-09-01T00:00:00.000Z' });
    await adapter.save([{ listId: 'a', title: 'Hi' }]);
    await adapter.remove(['r1', 'r2']);
    await adapter.open('r1');
    await adapter.openPrivacySettings();

    expect(calls).toEqual([
      { command: 'plugin:reminders|authorization_status', args: undefined },
      { command: 'plugin:reminders|request_access', args: undefined },
      { command: 'plugin:reminders|lists', args: undefined },
      {
        command: 'plugin:reminders|fetch',
        args: { listIds: ['a', 'b'], completedAfter: '2026-09-01T00:00:00.000Z' }
      },
      { command: 'plugin:reminders|save', args: { upserts: [{ listId: 'a', title: 'Hi' }] } },
      { command: 'plugin:reminders|remove', args: { ids: ['r1', 'r2'] } },
      { command: 'plugin:reminders|open', args: { id: 'r1' } },
      { command: 'plugin:reminders|open_privacy_settings', args: undefined }
    ]);
  });

  it('returns what the plugin returns', async () => {
    const saved = [{ id: 'r1', externalId: null }];
    const { adapter } = setup({ save: saved, lists: [{ id: 'l' }] });
    expect(await adapter.save([{ listId: 'l' }])).toBe(saved);
    expect(await adapter.lists()).toEqual([{ id: 'l' }]);
  });

  it('turns a string rejection from the plugin into an Error', async () => {
    const failing = new TauriRemindersAdapter({
      invoke: async () => {
        throw 'Reminders access is not granted';
      },
      listen: async () => () => {}
    });
    await expect(failing.lists()).rejects.toThrow('Reminders access is not granted');
  });
});

describe('deadline alarm conversion', () => {
  it('turns a local date and time into the ISO instant of that local moment', () => {
    expect(localInstant('2026-10-10', '09:00')).toBe(new Date(2026, 9, 10, 9, 0).toISOString());
    expect(localInstant('2026-01-02', '23:45')).toBe(new Date(2026, 0, 2, 23, 45).toISOString());
  });

  it('defaults the time to 09:00', () => {
    expect(localInstant('2026-10-10')).toBe(new Date(2026, 9, 10, 9, 0).toISOString());
  });

  it.each(['Europe/Berlin', 'America/Los_Angeles', 'Pacific/Auckland'])(
    'is the wall-clock time in %s',
    zone => {
      vi.stubEnv('TZ', zone);
      const instant = new Date(localInstant('2026-10-10', '09:30'));
      expect(instant.getFullYear()).toBe(2026);
      expect(instant.getMonth()).toBe(9);
      expect(instant.getDate()).toBe(10);
      expect(instant.getHours()).toBe(9);
      expect(instant.getMinutes()).toBe(30);
    }
  );

  it('rejects malformed components', () => {
    expect(() => localInstant('10/10/2026', '09:00')).toThrow();
    expect(() => localInstant('2026-10-10', '9am')).toThrow();
  });

  it('sets a new alarm: the date becomes an instant and the time is consumed', () => {
    const wire = toPluginUpsert({
      id: 'r1',
      listId: 'l',
      deadlineAlarmDate: '2026-10-10',
      deadlineAlarmTime: '08:15'
    });
    expect(wire).toEqual({
      id: 'r1',
      listId: 'l',
      deadlineAlarmDate: new Date(2026, 9, 10, 8, 15).toISOString()
    });
    expect(wire).not.toHaveProperty('deadlineAlarmTime');
  });

  it('replaces an alarm: both instants, at the same time of day', () => {
    const wire = toPluginUpsert({
      id: 'r1',
      listId: 'l',
      deadlineAlarmDate: '2026-10-12',
      previousDeadlineAlarmDate: '2026-10-10',
      deadlineAlarmTime: '09:00'
    });
    expect(wire.deadlineAlarmDate).toBe(new Date(2026, 9, 12, 9, 0).toISOString());
    expect(wire.previousDeadlineAlarmDate).toBe(new Date(2026, 9, 10, 9, 0).toISOString());
  });

  it('clears an alarm with the previous date alone (null is not sent for the new one)', () => {
    const wire = toPluginUpsert({
      id: 'r1',
      listId: 'l',
      deadlineAlarmDate: null,
      previousDeadlineAlarmDate: '2026-10-10'
    });
    expect(wire).not.toHaveProperty('deadlineAlarmDate');
    expect(wire.previousDeadlineAlarmDate).toBe(new Date(2026, 9, 10, 9, 0).toISOString());
  });

  it('leaves the alarms alone when neither date is given, or both are empty', () => {
    expect(toPluginUpsert({ listId: 'l', title: 'x' })).toEqual({ listId: 'l', title: 'x' });
    expect(
      toPluginUpsert({
        listId: 'l',
        deadlineAlarmDate: null,
        previousDeadlineAlarmDate: null,
        deadlineAlarmTime: '09:00'
      })
    ).toEqual({ listId: 'l' });
  });
});

describe('absent versus null', () => {
  it('drops undefined fields and keeps null ones, which clear on the plugin side', () => {
    const upsert: ReminderUpsert = {
      id: 'r1',
      listId: 'l',
      title: undefined,
      notes: null,
      url: null,
      completionDate: null,
      due: null,
      completed: false
    };
    const wire = toPluginUpsert(upsert);
    expect(wire).toEqual({
      id: 'r1',
      listId: 'l',
      notes: null,
      url: null,
      completionDate: null,
      due: null,
      completed: false
    });
    expect('title' in wire).toBe(false);
    // What actually crosses the IPC boundary keeps the distinction.
    expect(JSON.parse(JSON.stringify(wire))).toEqual(wire);
  });

  it('passes a due date through with its optional time', () => {
    expect(toPluginUpsert({ listId: 'l', due: { date: '2026-10-04', time: '09:30' } }).due).toEqual(
      { date: '2026-10-04', time: '09:30' }
    );
  });

  it('save() sends the converted upserts, in order', async () => {
    const { adapter, calls } = setup({ save: [] });
    await adapter.save([
      { listId: 'l', title: 'a', deadlineAlarmDate: '2026-10-10', deadlineAlarmTime: '09:00' },
      { id: 'r2', listId: 'l', notes: null }
    ]);
    expect(calls[0].args).toEqual({
      upserts: [
        { listId: 'l', title: 'a', deadlineAlarmDate: new Date(2026, 9, 10, 9, 0).toISOString() },
        { id: 'r2', listId: 'l', notes: null }
      ]
    });
  });
});

describe('events', () => {
  it('onChanged listens for reminders://changed and unsubscribes', async () => {
    const { adapter, listen, handlers, unlisten } = setup();
    const callback = vi.fn();

    const unsubscribe = adapter.onChanged(callback);
    await Promise.resolve();
    expect(listen).toHaveBeenCalledWith('reminders://changed', expect.any(Function));

    handlers.get('reminders://changed')?.({ payload: null });
    expect(callback).toHaveBeenCalledTimes(1);

    unsubscribe();
    expect(unlisten).toHaveBeenCalledTimes(1);
    handlers.get('reminders://changed')?.({ payload: null });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('an unsubscribe before the listener is registered still cancels it', async () => {
    const unlisten = vi.fn();
    let resolveListen: (fn: () => void) => void = () => {};
    const adapter = new TauriRemindersAdapter({
      invoke: async () => undefined,
      listen: () => new Promise(resolve => (resolveListen = resolve))
    });

    const unsubscribe = adapter.onChanged(vi.fn());
    unsubscribe();
    resolveListen(unlisten);
    await Promise.resolve();
    await Promise.resolve();

    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('onAuthorizationChanged delivers the status payload', async () => {
    const { adapter, handlers } = setup();
    const callback = vi.fn();

    adapter.onAuthorizationChanged(callback);
    await Promise.resolve();
    handlers.get('reminders://authorization-changed')?.({ payload: 'denied' });

    expect(callback).toHaveBeenCalledWith('denied');
  });
});

describe('unavailableReason', () => {
  it('is undefined until the plugin says unavailable, then explains', async () => {
    const { adapter } = setup({ authorization_status: 'unavailable' });
    expect(adapter.unavailableReason).toBeUndefined();

    expect(await adapter.authorizationStatus()).toBe('unavailable');
    expect(adapter.unavailableReason).toBe(UNAVAILABLE_REASON);
    expect(UNAVAILABLE_REASON).toBe('Requires macOS 14 or later');
  });

  it('goes away when a later status is usable', async () => {
    const { adapter, handlers } = setup({ authorization_status: 'unavailable' });
    await adapter.authorizationStatus();
    adapter.onAuthorizationChanged(() => {});
    await Promise.resolve();
    handlers.get('reminders://authorization-changed')?.({ payload: 'fullAccess' });
    expect(adapter.unavailableReason).toBeUndefined();
  });
});
