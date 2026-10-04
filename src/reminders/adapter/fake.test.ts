import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRemindersAdapter } from './fake';
import { UnavailableRemindersAdapter } from './unavailable';
import type { ReminderList, ReminderRecord } from '../types';

const inbox: ReminderList = {
  id: 'list-inbox',
  title: 'Reminders',
  color: '#ff9500',
  source: 'iCloud',
  isDefault: true,
  allowsModifications: true
};
const groceries: ReminderList = {
  ...inbox,
  id: 'list-groceries',
  title: 'Groceries',
  isDefault: false
};

function reminder(overrides: Partial<ReminderRecord> & { id: string }): ReminderRecord {
  return {
    externalId: `ext-${overrides.id}`,
    listId: inbox.id,
    title: overrides.id,
    notes: null,
    url: null,
    priority: 0,
    completed: false,
    completionDate: null,
    due: null,
    hasRecurrence: false,
    created: '2026-09-01T08:00:00.000Z',
    lastModified: '2026-09-01T08:00:00.000Z',
    ...overrides
  };
}

const AFTER = '2026-09-20T00:00:00.000Z';

describe('FakeRemindersAdapter', () => {
  let adapter: FakeRemindersAdapter;

  afterEach(() => {
    adapter?.dispose();
    vi.useRealTimers();
  });

  describe('fetch', () => {
    it('honors listIds', async () => {
      adapter = new FakeRemindersAdapter({
        lists: [inbox, groceries],
        reminders: [
          reminder({ id: 'a' }),
          reminder({ id: 'b', listId: groceries.id }),
          reminder({ id: 'c', listId: 'unpaired' })
        ]
      });

      const got = await adapter.fetch({ listIds: [groceries.id], completedAfter: AFTER });
      expect(got.map(r => r.id)).toEqual(['b']);
      const both = await adapter.fetch({
        listIds: [inbox.id, groceries.id],
        completedAfter: AFTER
      });
      expect(both.map(r => r.id)).toEqual(['a', 'b']);
      expect(await adapter.fetch({ listIds: [], completedAfter: AFTER })).toEqual([]);
    });

    it('returns incomplete reminders plus completed ones at or after completedAfter', async () => {
      adapter = new FakeRemindersAdapter({
        lists: [inbox],
        reminders: [
          reminder({ id: 'open' }),
          reminder({ id: 'old', completed: true, completionDate: '2026-09-19T23:59:59.999Z' }),
          reminder({ id: 'edge', completed: true, completionDate: AFTER }),
          reminder({ id: 'new', completed: true, completionDate: '2026-09-30T12:00:00.000Z' }),
          reminder({ id: 'undated', completed: true, completionDate: null })
        ]
      });

      const got = await adapter.fetch({ listIds: [inbox.id], completedAfter: AFTER });
      expect(got.map(r => r.id)).toEqual(['open', 'edge', 'new']);
    });

    it('keeps recurring reminders (the reconciler skips them) and returns copies', async () => {
      adapter = new FakeRemindersAdapter({
        lists: [inbox],
        reminders: [reminder({ id: 'weekly', hasRecurrence: true })]
      });

      const [got] = await adapter.fetch({ listIds: [inbox.id], completedAfter: AFTER });
      expect(got.hasRecurrence).toBe(true);
      got.title = 'mutated by the caller';
      expect(adapter.getReminder('weekly')?.title).toBe('weekly');
    });
  });

  describe('save and remove', () => {
    it('creates reminders with ids and externalIds, bumps lastModified, and emits one change per batch', async () => {
      const clock = vi.fn(() => new Date('2026-10-01T10:00:00.000Z'));
      adapter = new FakeRemindersAdapter({ lists: [inbox], now: clock });
      const onChanged = vi.fn();
      adapter.onChanged(onChanged);

      const saved = await adapter.save([
        { listId: inbox.id, title: 'Call the dentist', due: { date: '2026-10-05' } },
        { listId: inbox.id, title: 'Buy milk', notes: '2 litres' }
      ]);

      expect(saved).toHaveLength(2);
      expect(saved[0].id).not.toBe(saved[1].id);
      expect(saved.every(s => s.externalId !== null)).toBe(true);
      expect(onChanged).toHaveBeenCalledTimes(1);
      const first = adapter.getReminder(saved[0].id);
      expect(first).toMatchObject({
        title: 'Call the dentist',
        due: { date: '2026-10-05' },
        notes: null,
        completed: false,
        priority: 0,
        hasRecurrence: false,
        created: '2026-10-01T10:00:00.000Z',
        lastModified: '2026-10-01T10:00:00.000Z'
      });
      expect(adapter.all()).toHaveLength(2);
    });

    it('updates by id, touching only the fields it carries, and bumps lastModified', async () => {
      let now = new Date('2026-10-01T10:00:00.000Z');
      adapter = new FakeRemindersAdapter({
        lists: [inbox],
        reminders: [
          reminder({ id: 'r1', notes: 'keep me', url: 'https://example.com', priority: 5 })
        ],
        now: () => now
      });
      const onChanged = vi.fn();
      adapter.onChanged(onChanged);

      now = new Date('2026-10-01T10:05:00.000Z');
      const [saved] = await adapter.save([{ id: 'r1', listId: inbox.id, title: 'Renamed' }]);

      expect(saved).toEqual({ id: 'r1', externalId: 'ext-r1' });
      expect(adapter.getReminder('r1')).toMatchObject({
        title: 'Renamed',
        notes: 'keep me',
        url: 'https://example.com',
        priority: 5,
        lastModified: '2026-10-01T10:05:00.000Z'
      });
      expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it('completes and uncompletes, setting and clearing completionDate', async () => {
      adapter = new FakeRemindersAdapter({
        lists: [inbox],
        reminders: [reminder({ id: 'r1' })],
        now: () => new Date('2026-10-01T10:00:00.000Z')
      });

      await adapter.save([{ id: 'r1', listId: inbox.id, completed: true }]);
      expect(adapter.getReminder('r1')).toMatchObject({
        completed: true,
        completionDate: '2026-10-01T10:00:00.000Z'
      });
      await adapter.save([{ id: 'r1', listId: inbox.id, completed: false }]);
      expect(adapter.getReminder('r1')).toMatchObject({ completed: false, completionDate: null });
    });

    it('rejects a batch with an unknown id or list without applying any of it', async () => {
      adapter = new FakeRemindersAdapter({ lists: [inbox] });
      const onChanged = vi.fn();
      adapter.onChanged(onChanged);

      await expect(
        adapter.save([
          { listId: inbox.id, title: 'fine' },
          { id: 'missing', listId: inbox.id, title: 'nope' }
        ])
      ).rejects.toThrow(/missing/);
      await expect(adapter.save([{ listId: 'nowhere', title: 'nope' }])).rejects.toThrow(/nowhere/);
      expect(adapter.all()).toEqual([]);
      expect(onChanged).not.toHaveBeenCalled();
    });

    it('removes reminders and emits one change for the batch', async () => {
      adapter = new FakeRemindersAdapter({
        lists: [inbox],
        reminders: [reminder({ id: 'a' }), reminder({ id: 'b' }), reminder({ id: 'c' })]
      });
      const onChanged = vi.fn();
      adapter.onChanged(onChanged);

      await adapter.remove(['a', 'b']);

      expect(adapter.all().map(r => r.id)).toEqual(['c']);
      expect(adapter.getReminder('a')).toBeUndefined();
      expect(onChanged).toHaveBeenCalledTimes(1);

      await adapter.remove(['already-gone']);
      expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it('stops notifying after unsubscribe', async () => {
      adapter = new FakeRemindersAdapter({ lists: [inbox] });
      const onChanged = vi.fn();
      const unsubscribe = adapter.onChanged(onChanged);
      unsubscribe();

      await adapter.save([{ listId: inbox.id, title: 'x' }]);
      expect(onChanged).not.toHaveBeenCalled();
    });
  });

  describe('externalId lag', () => {
    it('returns null at first, then assigns the externalId later with a change event', async () => {
      vi.useFakeTimers();
      adapter = new FakeRemindersAdapter({ lists: [inbox], externalIdDelayMs: 2000 });
      const onChanged = vi.fn();
      adapter.onChanged(onChanged);

      const [saved] = await adapter.save([{ listId: inbox.id, title: 'lagging' }]);
      expect(saved.externalId).toBeNull();
      expect(adapter.getReminder(saved.id)?.externalId).toBeNull();
      expect(onChanged).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1999);
      expect(adapter.getReminder(saved.id)?.externalId).toBeNull();
      vi.advanceTimersByTime(1);
      expect(adapter.getReminder(saved.id)?.externalId).toMatch(/^EXT-/);
      expect(onChanged).toHaveBeenCalledTimes(2);
    });

    it('flushExternalIds delivers pending ids at once, and a removed reminder never gets one', async () => {
      adapter = new FakeRemindersAdapter({ lists: [inbox], externalIdDelayMs: 60_000 });
      const [kept, removed] = await adapter.save([
        { listId: inbox.id, title: 'kept' },
        { listId: inbox.id, title: 'removed' }
      ]);
      await adapter.remove([removed.id]);

      adapter.flushExternalIds();

      expect(adapter.getReminder(kept.id)?.externalId).toMatch(/^EXT-/);
      expect(adapter.getReminder(removed.id)).toBeUndefined();
    });
  });

  describe('simulateExternalChange', () => {
    it('applies the mutator, bumps lastModified on what changed, and emits', () => {
      const now = new Date('2026-10-02T09:00:00.000Z');
      adapter = new FakeRemindersAdapter({
        lists: [inbox],
        reminders: [reminder({ id: 'a' }), reminder({ id: 'b' })],
        now: () => now
      });
      const onChanged = vi.fn();
      adapter.onChanged(onChanged);

      adapter.simulateExternalChange(draft => {
        draft.reminders[0].title = 'Edited in Reminders';
        draft.reminders.push(
          reminder({ id: 'siri', title: 'Siri capture', created: null, lastModified: null })
        );
      });

      expect(onChanged).toHaveBeenCalledTimes(1);
      expect(adapter.getReminder('a')).toMatchObject({
        title: 'Edited in Reminders',
        lastModified: '2026-10-02T09:00:00.000Z'
      });
      expect(adapter.getReminder('b')?.lastModified).toBe('2026-09-01T08:00:00.000Z');
      expect(adapter.getReminder('siri')).toMatchObject({
        created: '2026-10-02T09:00:00.000Z',
        lastModified: '2026-10-02T09:00:00.000Z'
      });
    });

    it('can delete reminders and lists, and respects a lastModified the mutator set', async () => {
      adapter = new FakeRemindersAdapter({
        lists: [inbox, groceries],
        reminders: [reminder({ id: 'a' }), reminder({ id: 'b' })]
      });

      adapter.simulateExternalChange(draft => {
        draft.reminders.splice(0, 1);
        draft.reminders[0].lastModified = '2026-01-01T00:00:00.000Z';
        draft.reminders[0].title = 'changed';
        draft.lists.pop();
      });

      expect(adapter.all()).toHaveLength(1);
      expect(adapter.getReminder('b')?.lastModified).toBe('2026-01-01T00:00:00.000Z');
      expect(await adapter.lists()).toEqual([inbox]);
    });
  });

  describe('authorization', () => {
    it('requestAccess resolves to the configured outcome once, then keeps the decision', async () => {
      adapter = new FakeRemindersAdapter({
        status: 'notDetermined',
        requestAccessOutcome: 'denied'
      });
      const statuses: string[] = [];
      adapter.onAuthorizationChanged(status => statuses.push(status));

      expect(await adapter.authorizationStatus()).toBe('notDetermined');
      expect(await adapter.requestAccess()).toBe('denied');
      adapter.requestAccessOutcome = 'fullAccess';
      expect(await adapter.requestAccess()).toBe('denied');
      expect(statuses).toEqual(['denied']);
    });

    it('setStatus emits only on a change, and commands reject without full access', async () => {
      adapter = new FakeRemindersAdapter({ lists: [inbox], status: 'denied' });
      const statuses: string[] = [];
      adapter.onAuthorizationChanged(status => statuses.push(status));

      adapter.setStatus('denied');
      expect(statuses).toEqual([]);
      await expect(adapter.lists()).rejects.toThrow(/not granted/);
      await expect(adapter.fetch({ listIds: [inbox.id], completedAfter: AFTER })).rejects.toThrow(
        /not granted/
      );
      await expect(adapter.save([{ listId: inbox.id }])).rejects.toThrow(/not granted/);
      await expect(adapter.remove(['x'])).rejects.toThrow(/not granted/);

      adapter.setStatus('fullAccess');
      expect(statuses).toEqual(['fullAccess']);
      expect(await adapter.lists()).toEqual([inbox]);
    });
  });

  it('counts opened reminders and privacy-settings opens', async () => {
    adapter = new FakeRemindersAdapter();
    await adapter.open('r1');
    await adapter.open('r2');
    await adapter.openPrivacySettings();

    expect(adapter.openedIds).toEqual(['r1', 'r2']);
    expect(adapter.openedPrivacySettings).toBe(1);
  });
});

describe('FakeRemindersAdapter deadline alarms (§7.1)', () => {
  function adapterWith(...reminders: ReminderRecord[]): FakeRemindersAdapter {
    return new FakeRemindersAdapter({ lists: [inbox], reminders });
  }

  it('adds one alarm at the date and time, and does not add a second at the same instant', async () => {
    const adapter = adapterWith(reminder({ id: 'r1' }));
    await adapter.save([
      { id: 'r1', listId: inbox.id, deadlineAlarmDate: '2026-11-03', deadlineAlarmTime: '08:30' }
    ]);
    await adapter.save([
      { id: 'r1', listId: inbox.id, deadlineAlarmDate: '2026-11-03', deadlineAlarmTime: '08:30' }
    ]);
    expect(adapter.getAlarms('r1')).toEqual([{ date: '2026-11-03', time: '08:30' }]);
  });

  it('uses 09:00 when no time is given, and a create can carry an alarm', async () => {
    const adapter = adapterWith();
    const [saved] = await adapter.save([
      { listId: inbox.id, title: 'New', deadlineAlarmDate: '2026-11-03' }
    ]);
    expect(adapter.getAlarms(saved.id)).toEqual([{ date: '2026-11-03', time: '09:00' }]);
  });

  it('replaces the alarm at the previous date and leaves user alarms alone', async () => {
    const adapter = adapterWith(reminder({ id: 'r1' }));
    adapter.simulateExternalChange(draft => {
      draft.alarms.r1 = [
        { date: '2026-11-03', time: '07:00' },
        { date: '2026-11-03', time: '09:00' }
      ];
    });
    await adapter.save([
      {
        id: 'r1',
        listId: inbox.id,
        deadlineAlarmDate: '2026-11-10',
        previousDeadlineAlarmDate: '2026-11-03'
      }
    ]);
    expect(adapter.getAlarms('r1')).toEqual([
      { date: '2026-11-03', time: '07:00' },
      { date: '2026-11-10', time: '09:00' }
    ]);
  });

  it('removes the alarm with null, and an upsert without the field leaves alarms untouched', async () => {
    const adapter = adapterWith(reminder({ id: 'r1' }));
    await adapter.save([{ id: 'r1', listId: inbox.id, deadlineAlarmDate: '2026-11-03' }]);
    await adapter.save([{ id: 'r1', listId: inbox.id, title: 'renamed' }]);
    expect(adapter.getAlarms('r1')).toHaveLength(1);
    await adapter.save([
      {
        id: 'r1',
        listId: inbox.id,
        deadlineAlarmDate: null,
        previousDeadlineAlarmDate: '2026-11-03'
      }
    ]);
    expect(adapter.getAlarms('r1')).toEqual([]);
  });

  it('keeps alarms out of fetched records and drops them with the reminder', async () => {
    const adapter = adapterWith(reminder({ id: 'r1' }));
    await adapter.save([{ id: 'r1', listId: inbox.id, deadlineAlarmDate: '2026-11-03' }]);
    const [record] = await adapter.fetch({ listIds: [inbox.id], completedAfter: AFTER });
    expect(Object.keys(record)).not.toContain('alarms');
    expect(Object.keys(record)).not.toContain('deadlineAlarmDate');
    await adapter.remove(['r1']);
    expect(adapter.getAlarms('r1')).toEqual([]);
  });
});

describe('UnavailableRemindersAdapter', () => {
  it('reports unavailable with a reason and rejects everything else', async () => {
    const adapter = new UnavailableRemindersAdapter('Browser build');

    expect(adapter.unavailableReason).toBe('Browser build');
    expect(await adapter.authorizationStatus()).toBe('unavailable');
    expect(await adapter.requestAccess()).toBe('unavailable');
    await expect(adapter.lists()).rejects.toThrow(/Browser build.*lists/);
    await expect(adapter.fetch()).rejects.toThrow(/unavailable/);
    await expect(adapter.save()).rejects.toThrow(/unavailable/);
    await expect(adapter.remove()).rejects.toThrow(/unavailable/);
    await expect(adapter.open()).rejects.toThrow(/unavailable/);
    await expect(adapter.openPrivacySettings()).rejects.toThrow(/unavailable/);
    expect(() => adapter.onChanged()()).not.toThrow();
    expect(() => adapter.onAuthorizationChanged()()).not.toThrow();
  });
});
