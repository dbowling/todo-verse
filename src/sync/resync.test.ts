import { describe, expect, it, vi } from 'vitest';
import { createResyncScheduler, refetchIds, type ResyncDeps, type ResyncOutcome } from './resync';
import type { PendingView } from './outbox';
import type { MetaState, ServerRecord } from './types';
import type { TasksResponse } from './pb-types';
import type { ThingsData } from '../models/types';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS };

function emptyPending(): PendingView {
  return { pending: () => undefined, pendingKeys: () => [] };
}

function task(id: string, updated: string, overrides: Record<string, unknown> = {}): TasksResponse {
  return {
    id,
    collectionId: 'c1',
    collectionName: 'tasks',
    created: updated,
    updated,
    user: 'usr000000000001',
    name: `task ${id}`,
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    isInbox: false,
    deadline: '',
    upcomingAt: '',
    processedAt: '',
    deletedAt: '',
    purgedAt: '',
    project: '',
    tags: [],
    subtasks: [] as unknown[],
    ...overrides
  } as unknown as TasksResponse;
}

interface FakeCollectionData {
  probe?: { totalItems: number; maxUpdated: string };
  full?: ServerRecord<'tasks' | 'projects' | 'tags' | 'user_settings'>[];
}

function fakePb(
  data: Record<string, FakeCollectionData>,
  opts: { filterSpy?: (raw: string, since: string) => void } = {}
) {
  return {
    collection(name: string) {
      const entry = data[name] ?? {};
      return {
        getList: async () => ({
          totalItems: entry.probe?.totalItems ?? 0,
          items: entry.probe?.maxUpdated ? [{ updated: entry.probe.maxUpdated }] : []
        }),
        getFullList: async (options?: { filter?: string }) => {
          if (options?.filter) opts.filterSpy?.(options.filter, options.filter);
          return entry.full ?? [];
        },
        getOne: async () => {
          throw { status: 404, message: 'not found' };
        }
      };
    },
    filter(raw: string, params?: Record<string, string>) {
      const since = params?.since ?? '';
      opts.filterSpy?.(raw, since);
      return raw.replace('{:since}', since);
    }
  } as unknown as import('pocketbase').default;
}

function baseDeps(overrides: Partial<ResyncDeps> = {}): ResyncDeps {
  let meta: MetaState = { records: {}, cursor: {}, lastFullSyncAt: null };
  return {
    pb: fakePb({}),
    sync: {
      applyRemoteUpsert: vi.fn(),
      applyRemoteDelete: vi.fn(),
      replaceAll: vi.fn()
    },
    outbox: emptyPending(),
    getMeta: () => meta,
    setMeta: async next => {
      meta = next;
    },
    getLocalData: () => EMPTY_DATA,
    saveRecoverySlot: vi.fn(async () => {}),
    flushOutbox: vi.fn(),
    onResult: vi.fn(),
    clock: { now: () => Date.now() },
    ...overrides
  };
}

describe('resync: rollback detection', () => {
  it('count-regressed: fewer server records than this device has already confirmed', async () => {
    const meta: MetaState = {
      records: {
        'tasks/t1': { updated: '2026-01-01 00:00:00.000Z', tombstone: false },
        'tasks/t2': { updated: '2026-01-01 00:00:00.000Z', tombstone: false }
      },
      cursor: { tasks: '2026-01-01 00:00:00.000Z' },
      lastFullSyncAt: '2026-01-01 00:00:00.000Z'
    };
    const pb = fakePb({
      tasks: {
        probe: { totalItems: 1, maxUpdated: '2026-01-01 00:00:00.000Z' },
        full: [task('t1', '2026-01-01 00:00:00.000Z')]
      },
      projects: { probe: { totalItems: 0, maxUpdated: '' }, full: [] },
      tags: { probe: { totalItems: 0, maxUpdated: '' }, full: [] }
    });
    const saveRecoverySlot = vi.fn(async () => {});
    const onResult = vi.fn();
    const flushOutbox = vi.fn();
    const deps = baseDeps({ pb, getMeta: () => meta, saveRecoverySlot, onResult, flushOutbox });

    const scheduler = createResyncScheduler({ ...deps, debounceMs: 0 });
    scheduler.runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    expect(saveRecoverySlot).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'count-regressed' })
    );
    expect(flushOutbox).toHaveBeenCalled();
    const outcome = onResult.mock.calls[0][0] as ResyncOutcome;
    expect(outcome).toEqual({ outcome: 'ok', kind: 'full' });
  });

  it('cursor-regressed: the newest updated this device saw is no longer the newest on the server', async () => {
    const meta: MetaState = {
      records: { 'tasks/t1': { updated: '2026-01-05 00:00:00.000Z', tombstone: false } },
      cursor: { tasks: '2026-01-05 00:00:00.000Z' },
      lastFullSyncAt: '2026-01-05 00:00:00.000Z'
    };
    const pb = fakePb({
      tasks: {
        probe: { totalItems: 1, maxUpdated: '2026-01-01 00:00:00.000Z' },
        full: [task('t1', '2026-01-01 00:00:00.000Z')]
      },
      projects: { probe: { totalItems: 0, maxUpdated: '' }, full: [] },
      tags: { probe: { totalItems: 0, maxUpdated: '' }, full: [] }
    });
    const saveRecoverySlot = vi.fn(async () => {});
    const onResult = vi.fn();
    const deps = baseDeps({ pb, getMeta: () => meta, saveRecoverySlot, onResult });

    const scheduler = createResyncScheduler({ ...deps, debounceMs: 0 });
    scheduler.runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    expect(saveRecoverySlot).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'cursor-regressed' })
    );
  });

  it('saveRecoverySlot is passed both server and known counts', async () => {
    const meta: MetaState = {
      records: {
        'tasks/t1': { updated: '2026-01-01 00:00:00.000Z', tombstone: false },
        'tasks/t2': { updated: '2026-01-01 00:00:00.000Z', tombstone: false }
      },
      cursor: {},
      lastFullSyncAt: null
    };
    const pb = fakePb({
      tasks: { probe: { totalItems: 1, maxUpdated: '2026-01-01 00:00:00.000Z' }, full: [] },
      projects: { probe: { totalItems: 0, maxUpdated: '' }, full: [] },
      tags: { probe: { totalItems: 0, maxUpdated: '' }, full: [] }
    });
    const saveRecoverySlot = vi.fn(async () => {});
    const onResult = vi.fn();
    const deps = baseDeps({ pb, getMeta: () => meta, saveRecoverySlot, onResult });
    const scheduler = createResyncScheduler({ ...deps, debounceMs: 0 });
    scheduler.runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    expect(saveRecoverySlot).toHaveBeenCalledWith({
      reason: 'count-regressed',
      serverCounts: { tasks: 1, projects: 0, tags: 0, user_settings: 0 },
      knownCounts: { tasks: 2, projects: 0, tags: 0, user_settings: 0 }
    });
  });
});

describe('resync: delta vs full', () => {
  it('uses a delta filter with the 30s overlap when a cursor exists and 24h has not passed', async () => {
    const cursor = '2026-02-01 12:00:30.000Z';
    const meta: MetaState = {
      records: { 'tasks/t1': { updated: cursor, tombstone: false } },
      cursor: { tasks: cursor, projects: cursor, tags: cursor },
      lastFullSyncAt: '2026-02-01 11:00:00.000Z'
    };
    const now = new Date('2026-02-01 12:05:00.000Z').getTime();
    const filterCalls: string[] = [];
    const pb = fakePb(
      {
        tasks: { probe: { totalItems: 1, maxUpdated: cursor }, full: [] },
        projects: { probe: { totalItems: 0, maxUpdated: '' }, full: [] },
        tags: { probe: { totalItems: 0, maxUpdated: '' }, full: [] }
      },
      { filterSpy: (_raw, since) => filterCalls.push(since) }
    );
    const onResult = vi.fn();
    const deps = baseDeps({ pb, getMeta: () => meta, onResult, clock: { now: () => now } });
    const scheduler = createResyncScheduler({ ...deps, debounceMs: 0 });
    scheduler.runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    expect(onResult).toHaveBeenCalledWith({ outcome: 'ok', kind: 'delta' }, 'manual');
    // 30s before the cursor, in PocketBase's space-separated filter format.
    expect(filterCalls).toContain('2026-02-01 12:00:00.000Z');
  });

  it('forces a full refetch when 24h has passed since the last full sync', async () => {
    const cursor = '2026-01-01 00:00:00.000Z';
    const meta: MetaState = {
      records: {},
      cursor: { tasks: cursor, projects: cursor, tags: cursor },
      lastFullSyncAt: '2026-01-01 00:00:00.000Z'
    };
    const now = new Date('2026-01-03 00:00:00.000Z').getTime(); // > 24h later
    const pb = fakePb({
      tasks: { probe: { totalItems: 0, maxUpdated: '' }, full: [] },
      projects: { probe: { totalItems: 0, maxUpdated: '' }, full: [] },
      tags: { probe: { totalItems: 0, maxUpdated: '' }, full: [] }
    });
    const onResult = vi.fn();
    const deps = baseDeps({ pb, getMeta: () => meta, onResult, clock: { now: () => now } });
    const scheduler = createResyncScheduler({ ...deps, debounceMs: 0 });
    scheduler.runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    expect(onResult).toHaveBeenCalledWith({ outcome: 'ok', kind: 'full' }, 'manual');
  });

  it('does a full refetch on first load (no cursor yet)', async () => {
    const meta: MetaState = { records: {}, cursor: {}, lastFullSyncAt: null };
    const pb = fakePb({
      tasks: { probe: { totalItems: 0, maxUpdated: '' }, full: [] },
      projects: { probe: { totalItems: 0, maxUpdated: '' }, full: [] },
      tags: { probe: { totalItems: 0, maxUpdated: '' }, full: [] }
    });
    const onResult = vi.fn();
    const deps = baseDeps({ pb, getMeta: () => meta, onResult });
    const scheduler = createResyncScheduler({ ...deps, debounceMs: 0 });
    scheduler.runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());
    expect(onResult).toHaveBeenCalledWith({ outcome: 'ok', kind: 'full' }, 'manual');
  });
});

describe('resync: user_settings (the registry carries the singleton, P3)', () => {
  const settings = (updated: string, weekStartsOn: string) =>
    ({
      id: 'usr000000000001',
      collectionName: 'user_settings',
      created: updated,
      updated,
      user: 'usr000000000001',
      weekStartsOn,
      urgencyWindow: ''
    }) as unknown as ServerRecord<'user_settings'>;

  it('a full resync fetches user_settings and replaces data.settings with the server record', async () => {
    const pb = fakePb({
      user_settings: {
        probe: { totalItems: 1, maxUpdated: '2026-01-01 00:00:00.000Z' },
        full: [settings('2026-01-01 00:00:00.000Z', 'sunday')]
      }
    });
    const replaceAll = vi.fn();
    const onResult = vi.fn();
    const deps = baseDeps({
      pb,
      onResult,
      sync: { applyRemoteUpsert: vi.fn(), applyRemoteDelete: vi.fn(), replaceAll }
    });
    createResyncScheduler({ ...deps, debounceMs: 0 }).runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    expect(replaceAll).toHaveBeenCalledWith(
      expect.objectContaining({ settings: { weekStartsOn: 0, urgencyWindow: null } })
    );
  });

  it('a delta resync applies a changed settings record as an upsert', async () => {
    const cursor = '2026-02-01 12:00:30.000Z';
    const meta: MetaState = {
      records: {},
      cursor: { tasks: cursor, projects: cursor, tags: cursor, user_settings: cursor },
      lastFullSyncAt: '2026-02-01 11:00:00.000Z'
    };
    const pb = fakePb({
      user_settings: {
        probe: { totalItems: 1, maxUpdated: '2026-02-01 12:01:00.000Z' },
        full: [settings('2026-02-01 12:01:00.000Z', 'saturday')]
      }
    });
    const applyRemoteUpsert = vi.fn();
    const onResult = vi.fn();
    const deps = baseDeps({
      pb,
      getMeta: () => meta,
      onResult,
      clock: { now: () => new Date('2026-02-01 12:05:00.000Z').getTime() },
      sync: { applyRemoteUpsert, applyRemoteDelete: vi.fn(), replaceAll: vi.fn() }
    });
    createResyncScheduler({ ...deps, debounceMs: 0 }).runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    expect(onResult).toHaveBeenCalledWith({ outcome: 'ok', kind: 'delta' }, 'manual');
    expect(applyRemoteUpsert).toHaveBeenCalledWith({
      collection: 'user_settings',
      record: { weekStartsOn: 6, urgencyWindow: null }
    });
  });

  it('counts user_settings for rollback detection like any collection', async () => {
    const meta: MetaState = {
      records: {
        'user_settings/usr000000000001': { updated: '2026-01-01 00:00:00.000Z', tombstone: false }
      },
      cursor: {},
      lastFullSyncAt: null
    };
    const pb = fakePb({ user_settings: { probe: { totalItems: 0, maxUpdated: '' }, full: [] } });
    const saveRecoverySlot = vi.fn(async () => {});
    const onResult = vi.fn();
    const deps = baseDeps({ pb, getMeta: () => meta, saveRecoverySlot, onResult });
    createResyncScheduler({ ...deps, debounceMs: 0 }).runNow('manual');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());

    expect(saveRecoverySlot).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'count-regressed',
        serverCounts: expect.objectContaining({ user_settings: 0 }),
        knownCounts: expect.objectContaining({ user_settings: 1 })
      })
    );
  });
});

describe('resync: single-flight + debounce', () => {
  it('a trigger during a run schedules exactly one more run', async () => {
    // Only the *first* probe call (across the whole run) blocks; every later call inside the same or a
    // later run resolves immediately — otherwise resolving once would only unblock one of the three
    // sequential per-collection probes, not the whole run.
    const holder: { resolveFirst: (() => void) | null } = { resolveFirst: null };
    let blockedOnce = false;
    let callCount = 0;
    const pb = {
      collection() {
        return {
          getList: async () => {
            callCount++;
            if (!blockedOnce) {
              blockedOnce = true;
              await new Promise<void>(resolve => {
                holder.resolveFirst = resolve;
              });
            }
            return { totalItems: 0, items: [] };
          },
          getFullList: async () => []
        };
      },
      filter: (raw: string) => raw
    } as unknown as import('pocketbase').default;

    const onResult = vi.fn();
    const deps = baseDeps({ pb, onResult });
    const scheduler = createResyncScheduler({ ...deps, debounceMs: 0 });

    scheduler.trigger('connect');
    await vi.waitFor(() => expect(callCount).toBeGreaterThan(0));

    // Two more triggers while the first run is still in flight (blocked on `resolveFirst`).
    scheduler.trigger('online');
    scheduler.trigger('resume');

    // Let the first run finish. The second (merged) run isn't blocked — only the very first probe call
    // ever blocks — so both `onResult` calls (one per run) can land before the next check.
    holder.resolveFirst?.();
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledTimes(2));

    // Give any further (unwanted) run a chance to start.
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(onResult).toHaveBeenCalledTimes(2);
  });
});

describe('refetchIds', () => {
  it('applies a successfully refetched record through the overlay', async () => {
    const meta: MetaState = { records: {}, cursor: {}, lastFullSyncAt: null };
    const record = task('t1', '2026-01-01 00:00:00.000Z');
    const pb = {
      collection: () => ({
        getOne: async () => record
      })
    } as unknown as import('pocketbase').default;
    const applyRemoteUpsert = vi.fn();
    const applyRemoteDelete = vi.fn();
    const holder: { meta: MetaState | null } = { meta: null };

    await refetchIds(
      {
        pb,
        sync: { applyRemoteUpsert, applyRemoteDelete },
        outbox: emptyPending(),
        getMeta: () => meta,
        setMeta: async m => {
          holder.meta = m;
        }
      },
      [{ collection: 'tasks', id: 't1' }]
    );

    expect(applyRemoteUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'tasks',
        record: expect.objectContaining({ id: 't1' })
      })
    );
    expect(holder.meta?.records['tasks/t1']).toBeDefined();
  });

  it('treats a 404 as "not visible to this user" and removes it locally', async () => {
    const meta: MetaState = { records: {}, cursor: {}, lastFullSyncAt: null };
    const pb = {
      collection: () => ({
        getOne: async () => {
          throw { status: 404 };
        }
      })
    } as unknown as import('pocketbase').default;
    const applyRemoteDelete = vi.fn();

    await refetchIds(
      {
        pb,
        sync: { applyRemoteUpsert: vi.fn(), applyRemoteDelete },
        outbox: emptyPending(),
        getMeta: () => meta,
        setMeta: async () => {}
      },
      [{ collection: 'tasks', id: 'ghost' }]
    );

    expect(applyRemoteDelete).toHaveBeenCalledWith('tasks', 'ghost');
  });
});
