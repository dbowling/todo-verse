import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../sync/storage/memory';
import { LOG_MAX_ENTRIES, createLinkStore, remindersKey } from './linkStore';
import {
  DEFAULT_SETTINGS,
  type BridgeSettings,
  type Link,
  type LogEntry,
  type Shadow
} from './types';

const settings: BridgeSettings = {
  schemaVersion: 1,
  enabled: true,
  outbound: true,
  deleteBehavior: 'complete',
  deadlineAlarmTime: '08:30',
  pairings: [
    { listId: 'list-inbox', listTitle: 'Reminders', target: { kind: 'inbox' } },
    {
      listId: 'list-work',
      listTitle: 'Work',
      target: { kind: 'project', projectId: 'proj00000000001' }
    }
  ],
  completedWindowDays: 14
};

const links: Link[] = [
  {
    taskId: 'task00000000001',
    reminderId: 'r-1',
    externalId: 'ext-1',
    listId: 'list-inbox',
    retired: false
  },
  {
    taskId: 'task00000000002',
    reminderId: 'r-2',
    externalId: null,
    listId: 'list-work',
    retired: true
  }
];

const shadow: Shadow = {
  task00000000001: {
    name: 'Call the dentist',
    notes: '',
    completed: false,
    canceledInToverse: false,
    due: { date: '2026-10-05' },
    listId: 'list-inbox',
    deadlineAlarmDate: '2026-10-09'
  },
  task00000000002: {
    name: 'Old idea',
    notes: 'dropped',
    completed: true,
    canceledInToverse: true,
    due: null,
    listId: 'list-work',
    deadlineAlarmDate: null
  }
};

function entry(n: number): LogEntry {
  return {
    at: `2026-10-01T10:${String(n % 60).padStart(2, '0')}:00.000Z`,
    kind: 'info',
    message: `entry ${n}`
  };
}

describe('createLinkStore', () => {
  let store: MemoryStore;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    store = new MemoryStore();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('uses the toverse.reminders.v1.<userId>.* keys', () => {
    expect(remindersKey('user1', 'settings')).toBe('toverse.reminders.v1.user1.settings');
    expect(remindersKey('user1', 'links')).toBe('toverse.reminders.v1.user1.links');
    expect(remindersKey('user1', 'shadow')).toBe('toverse.reminders.v1.user1.shadow');
    expect(remindersKey('user1', 'log')).toBe('toverse.reminders.v1.user1.log');
  });

  describe('defaults when nothing is stored', () => {
    it('returns DEFAULT_SETTINGS, no links, an empty shadow and an empty log', async () => {
      const linkStore = createLinkStore(store, 'user1');

      expect(await linkStore.loadSettings()).toEqual(DEFAULT_SETTINGS);
      expect(await linkStore.loadLinks()).toEqual([]);
      expect(await linkStore.loadShadow()).toEqual({});
      expect(await linkStore.loadLog()).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('the defaults match REMINDERS_SYNC §10 and are a fresh copy each time', async () => {
      const linkStore = createLinkStore(store, 'user1');
      const loaded = await linkStore.loadSettings();

      expect(loaded).toEqual({
        schemaVersion: 1,
        enabled: false,
        outbound: false,
        deleteBehavior: 'remove',
        deadlineAlarmTime: '09:00',
        pairings: [],
        completedWindowDays: 30
      });
      loaded.pairings.push({ listId: 'x', listTitle: 'x', target: { kind: 'inbox' } });
      expect((await linkStore.loadSettings()).pairings).toEqual([]);
      expect(DEFAULT_SETTINGS.pairings).toEqual([]);
    });
  });

  describe('round trips', () => {
    it('settings', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await linkStore.saveSettings(settings);
      expect(await linkStore.loadSettings()).toEqual(settings);
    });

    it('links', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await linkStore.saveLinks(links);
      expect(await linkStore.loadLinks()).toEqual(links);
    });

    it('shadow', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await linkStore.saveShadow(shadow);
      expect(await linkStore.loadShadow()).toEqual(shadow);
    });

    it('log', async () => {
      const linkStore = createLinkStore(store, 'user1');
      const entries: LogEntry[] = [
        {
          at: '2026-10-01T10:00:00.000Z',
          kind: 'import',
          message: 'Added "Buy milk"',
          reminderId: 'r-1'
        },
        {
          at: '2026-10-01T10:01:00.000Z',
          kind: 'conflict',
          message: 'Kept the Toverse title',
          taskId: 't-1'
        }
      ];
      await linkStore.appendLog(...entries);
      expect(await linkStore.loadLog()).toEqual(entries);
    });

    it('stamps schemaVersion 1 on every stored value', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await linkStore.saveSettings({ ...settings, schemaVersion: 99 });
      await linkStore.saveLinks(links);
      await linkStore.saveShadow(shadow);
      await linkStore.appendLog(entry(1));

      for (const key of ['settings', 'links', 'shadow', 'log'] as const) {
        const raw = await store.get<{ schemaVersion: number }>(remindersKey('user1', key));
        expect(raw?.schemaVersion, key).toBe(1);
      }
      expect(await linkStore.loadSettings()).toEqual(settings);
    });

    it('does not alias what it was given or returns', async () => {
      const linkStore = createLinkStore(store, 'user1');
      const mine = structuredClone(links);
      await linkStore.saveLinks(mine);
      mine[0].retired = true;
      expect((await linkStore.loadLinks())[0].retired).toBe(false);
    });
  });

  describe('per-user namespacing', () => {
    it('keeps each user’s state apart', async () => {
      const alice = createLinkStore(store, 'alice');
      const bob = createLinkStore(store, 'bob');
      await alice.saveSettings(settings);
      await alice.saveLinks(links);
      await alice.saveShadow(shadow);
      await alice.appendLog(entry(1));

      expect(await bob.loadSettings()).toEqual(DEFAULT_SETTINGS);
      expect(await bob.loadLinks()).toEqual([]);
      expect(await bob.loadShadow()).toEqual({});
      expect(await bob.loadLog()).toEqual([]);

      await bob.saveLinks([links[0]]);
      expect(await alice.loadLinks()).toEqual(links);
      expect(await bob.loadLinks()).toEqual([links[0]]);
    });

    it('writes under the documented keys only', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await linkStore.saveSettings(settings);
      await linkStore.saveLinks(links);
      await linkStore.saveShadow(shadow);
      await linkStore.appendLog(entry(1));

      expect(await store.keys('')).toEqual([
        'toverse.reminders.v1.user1.links',
        'toverse.reminders.v1.user1.log',
        'toverse.reminders.v1.user1.settings',
        'toverse.reminders.v1.user1.shadow'
      ]);
    });
  });

  describe('unknown or malformed stored values', () => {
    it('ignores a value with an unknown schemaVersion, warns, and uses defaults', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await store.set(remindersKey('user1', 'settings'), { ...settings, schemaVersion: 2 });
      await store.set(remindersKey('user1', 'links'), { schemaVersion: 2, links });
      await store.set(remindersKey('user1', 'shadow'), { schemaVersion: 7, shadow });
      await store.set(remindersKey('user1', 'log'), { schemaVersion: 0, entries: [entry(1)] });

      expect(await linkStore.loadSettings()).toEqual(DEFAULT_SETTINGS);
      expect(await linkStore.loadLinks()).toEqual([]);
      expect(await linkStore.loadShadow()).toEqual({});
      expect(await linkStore.loadLog()).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(4);
      expect(warn.mock.calls[0][0]).toMatch(/settings/);
    });

    it('treats a missing version, wrong shapes and non-objects the same way, without throwing', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await store.set(remindersKey('user1', 'settings'), { enabled: true });
      await store.set(remindersKey('user1', 'links'), 'garbage');
      await store.set(remindersKey('user1', 'shadow'), { schemaVersion: 1, shadow: [] });
      await store.set(remindersKey('user1', 'log'), null);

      await expect(linkStore.loadSettings()).resolves.toEqual(DEFAULT_SETTINGS);
      await expect(linkStore.loadLinks()).resolves.toEqual([]);
      await expect(linkStore.loadShadow()).resolves.toEqual({});
      await expect(linkStore.loadLog()).resolves.toEqual([]);
    });

    it('replaces an ignored value on the next write', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await store.set(remindersKey('user1', 'log'), {
        schemaVersion: 5,
        entries: [entry(1), entry(2)]
      });

      await linkStore.appendLog(entry(3));

      expect(await linkStore.loadLog()).toEqual([entry(3)]);
    });
  });

  describe('log', () => {
    it('appends newest last', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await linkStore.appendLog(entry(1));
      await linkStore.appendLog(entry(2), entry(3));

      expect((await linkStore.loadLog()).map(e => e.message)).toEqual([
        'entry 1',
        'entry 2',
        'entry 3'
      ]);
    });

    it('caps at 200 entries, dropping the oldest', async () => {
      const linkStore = createLinkStore(store, 'user1');
      expect(LOG_MAX_ENTRIES).toBe(200);
      await linkStore.appendLog(...Array.from({ length: 195 }, (_, i) => entry(i)));
      await linkStore.appendLog(...Array.from({ length: 10 }, (_, i) => entry(195 + i)));

      const log = await linkStore.loadLog();
      expect(log).toHaveLength(200);
      expect(log[0].message).toBe('entry 5');
      expect(log.at(-1)?.message).toBe('entry 204');
    });

    it('caps a single oversized append too', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await linkStore.appendLog(...Array.from({ length: 250 }, (_, i) => entry(i)));

      const log = await linkStore.loadLog();
      expect(log).toHaveLength(200);
      expect(log[0].message).toBe('entry 50');
    });

    it('loses nothing when appends overlap', async () => {
      const linkStore = createLinkStore(store, 'user1');
      await Promise.all([1, 2, 3, 4, 5].map(n => linkStore.appendLog(entry(n))));

      expect((await linkStore.loadLog()).map(e => e.message)).toEqual([
        'entry 1',
        'entry 2',
        'entry 3',
        'entry 4',
        'entry 5'
      ]);
    });
  });

  describe('eraseAll', () => {
    it('deletes this user’s four keys and nothing else', async () => {
      const mine = createLinkStore(store, 'user1');
      const other = createLinkStore(store, 'user10');
      await mine.saveSettings(settings);
      await mine.saveLinks(links);
      await mine.saveShadow(shadow);
      await mine.appendLog(entry(1));
      await other.saveLinks(links);
      await store.set('toverse.sync.v1.user1.cache', { keep: true });

      await mine.eraseAll();

      expect(await store.keys('toverse.reminders.v1.user1.')).toEqual([]);
      expect(await mine.loadSettings()).toEqual(DEFAULT_SETTINGS);
      expect(await mine.loadLinks()).toEqual([]);
      expect(await other.loadLinks()).toEqual(links);
      expect(await store.get('toverse.sync.v1.user1.cache')).toEqual({ keep: true });
    });

    it('is a no-op when there is nothing stored', async () => {
      await expect(createLinkStore(store, 'user1').eraseAll()).resolves.toBeUndefined();
    });
  });
});
