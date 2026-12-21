import { describe, expect, it } from 'vitest';
import { CacheStore, EMPTY_META, MetaStore, RECOVERY_MAX_SLOTS, RecoveryStore } from './persist';
import { MemoryStore } from './storage/memory';
import type { ThingsData } from '../models/types';
import type { MetaState } from './types';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

const USER = 'usr000000000001';
const NOW = new Date('2026-02-01T12:00:00.000Z');
const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS };

describe('MetaStore', () => {
  it('starts empty when nothing is stored', async () => {
    const meta = await new MetaStore(new MemoryStore(), USER).load();
    expect(meta).toEqual(EMPTY_META);
  });

  it('round-trips a saved MetaState', async () => {
    const store = new MemoryStore();
    const state: MetaState = {
      records: { 'tasks/t1': { updated: NOW.toISOString(), tombstone: false } },
      cursor: { tasks: NOW.toISOString() },
      lastFullSyncAt: NOW.toISOString()
    };
    await new MetaStore(store, USER).save(state);
    expect(await new MetaStore(store, USER).load()).toEqual(state);
  });

  it('falls back to empty on a corrupt stored value, rather than throwing', async () => {
    const store = new MemoryStore();
    await store.set('toverse.sync.v1.usr000000000001.meta', { garbage: true });
    expect(await new MetaStore(store, USER).load()).toEqual(EMPTY_META);
  });

  it('namespaces per user', async () => {
    const store = new MemoryStore();
    await new MetaStore(store, 'userA').save({
      records: {},
      cursor: {},
      lastFullSyncAt: '2026-01-01T00:00:00.000Z'
    });
    expect(await new MetaStore(store, 'userB').load()).toEqual(EMPTY_META);
  });
});

describe('CacheStore', () => {
  it('returns null when nothing is stored', async () => {
    expect(await new CacheStore(new MemoryStore(), USER).load()).toBeNull();
  });

  it('round-trips ThingsData', async () => {
    const store = new MemoryStore();
    const data: ThingsData = {
      ...EMPTY_DATA,
      tags: [{ id: 'tag000000000001', name: 'Work', isArea: false, areaOrder: null }]
    };
    await new CacheStore(store, USER).save(data, NOW);
    expect(await new CacheStore(store, USER).load()).toEqual(data);
  });

  it('round-trips set preferences', async () => {
    const store = new MemoryStore();
    const data: ThingsData = { ...EMPTY_DATA, settings: { weekStartsOn: 0, urgencyWindow: 3 } };
    await new CacheStore(store, USER).save(data, NOW);
    expect((await new CacheStore(store, USER).load())?.settings).toEqual(data.settings);
  });

  it('loads a cache written before settings existed with every preference null', async () => {
    const store = new MemoryStore();
    await store.set('toverse.sync.v1.usr000000000001.cache', {
      schemaVersion: 1,
      savedAt: NOW.toISOString(),
      data: {
        tasks: [],
        projects: [],
        tags: [{ id: 'tag000000000001', name: 'Work', isArea: false, areaOrder: null }]
      }
    });
    const loaded = await new CacheStore(store, USER).load();
    expect(loaded?.tags).toHaveLength(1);
    expect(loaded?.settings).toEqual({ weekStartsOn: null, urgencyWindow: null });
  });
});

describe('RecoveryStore', () => {
  it('starts empty', async () => {
    expect(await new RecoveryStore(new MemoryStore(), USER).list()).toEqual([]);
  });

  it('adds newest-first and caps at RECOVERY_MAX_SLOTS', async () => {
    const store = new MemoryStore();
    const recovery = new RecoveryStore(store, USER);
    for (let i = 0; i < RECOVERY_MAX_SLOTS + 2; i++) {
      await recovery.add(
        {
          reason: 'count-regressed',
          data: EMPTY_DATA,
          outbox: [],
          serverCounts: { tasks: i, projects: 0, tags: 0 },
          knownCounts: { tasks: i + 1, projects: 0, tags: 0 }
        },
        `slot${i}`,
        NOW
      );
    }
    const slots = await recovery.list();
    expect(slots).toHaveLength(RECOVERY_MAX_SLOTS);
    // Newest first: the last one added is first in the list.
    expect(slots[0].id).toBe(`slot${RECOVERY_MAX_SLOTS + 1}`);
  });

  it('discards a slot by id', async () => {
    const store = new MemoryStore();
    const recovery = new RecoveryStore(store, USER);
    await recovery.add(
      {
        reason: 'manual',
        data: EMPTY_DATA,
        outbox: [],
        serverCounts: { tasks: 0, projects: 0, tags: 0 },
        knownCounts: { tasks: 0, projects: 0, tags: 0 }
      },
      'slot1',
      NOW
    );
    await recovery.discard('slot1');
    expect(await recovery.list()).toEqual([]);
  });

  it('marks one slot`s banner dismissed without touching the others', async () => {
    const store = new MemoryStore();
    const recovery = new RecoveryStore(store, USER);
    const counts = { tasks: 0, projects: 0, tags: 0 };
    await recovery.add(
      {
        reason: 'count-regressed',
        data: EMPTY_DATA,
        outbox: [],
        serverCounts: counts,
        knownCounts: counts
      },
      'slot1',
      NOW
    );
    await recovery.add(
      {
        reason: 'cursor-regressed',
        data: EMPTY_DATA,
        outbox: [],
        serverCounts: counts,
        knownCounts: counts
      },
      'slot2',
      NOW
    );

    const result = await recovery.markBannerDismissed('slot2');

    expect(result.find(s => s.id === 'slot2')?.bannerDismissed).toBe(true);
    expect(result.find(s => s.id === 'slot1')?.bannerDismissed).toBeUndefined();
    // Persisted, not just returned:
    expect((await recovery.list()).find(s => s.id === 'slot2')?.bannerDismissed).toBe(true);
  });

  it('loads a slot saved before user_settings joined the registry (counts without it)', async () => {
    const store = new MemoryStore();
    const recovery = new RecoveryStore(store, USER);
    await recovery.add(
      {
        reason: 'count-regressed',
        data: EMPTY_DATA,
        outbox: [],
        serverCounts: { tasks: 1, projects: 0, tags: 0 },
        knownCounts: { tasks: 2, projects: 0, tags: 0 }
      },
      'old',
      NOW
    );
    const [slot] = await recovery.list();
    expect(slot.serverCounts.tasks).toBe(1);
    // A reader treats the missing count as 0.
    expect(slot.serverCounts.user_settings ?? 0).toBe(0);
    expect(slot.knownCounts.user_settings ?? 0).toBe(0);
  });
});
