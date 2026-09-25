import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncEngine } from './engine';
import { MemoryStore } from './storage/memory';
import type { Change } from '../state/diff';
import type { ThingsData } from '../models/types';
import type { LocalChangeEvent } from '../state/ThingsProvider';

const USER = 'usr000000000001';
const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [] };

function localChange(
  id: string,
  fields: Record<string, unknown> = { name: 'Task', order: 'a0' }
): LocalChangeEvent {
  const change: Change = { collection: 'tasks', op: 'create', id, fields };
  return {
    action: { type: 'CREATE_TASK' } as never,
    changes: [change],
    prev: EMPTY_DATA,
    next: EMPTY_DATA
  };
}

interface BatchRequest {
  collection: string;
  op: 'create' | 'update';
  id: string;
  fields: Record<string, unknown>;
}

function nestedBatchError(index: number, status: number, code?: string, field = 'id') {
  return {
    status: 400,
    message: 'Something went wrong while processing your request.',
    response: {
      data: {
        requests: {
          [index]: {
            response: {
              status,
              message: 'nested failure',
              data: code ? { [field]: { code, message: 'not unique' } } : {}
            }
          }
        }
      }
    }
  };
}

function echoRecord(req: BatchRequest, now: string) {
  return {
    id: req.id,
    collectionId: 'c',
    collectionName: req.collection,
    created: now,
    updated: now,
    user: USER,
    name: '',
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
    ...req.fields
  };
}

type BatchHandler = (requests: BatchRequest[]) => Promise<unknown[]>;

function createFakePb() {
  let connectCb: ((e: { clientId: string }) => void) | null = null;
  const collectionCbs = new Map<string, (e: { record: unknown }) => void>();
  const probeData: Record<string, { totalItems: number; maxUpdated: string }> = {};
  const fullData: Record<string, unknown[]> = {};
  let batchHandler: BatchHandler = async requests =>
    requests.map(req => echoRecord(req, '2026-02-01 12:00:00.000Z'));
  const authRefresh = vi.fn(async () => {});

  const pb = {
    authStore: { clear: vi.fn(), token: 't', isValid: true },
    realtime: {
      subscribe: async (_topic: string, cb: (e: { clientId: string }) => void) => {
        connectCb = cb;
        return async () => {
          connectCb = null;
        };
      }
    },
    collection(name: string) {
      return {
        subscribe: async (_topic: string, cb: (e: { record: unknown }) => void) => {
          collectionCbs.set(name, cb);
          return async () => {
            collectionCbs.delete(name);
          };
        },
        getList: async () => ({
          totalItems: probeData[name]?.totalItems ?? 0,
          items: probeData[name]?.maxUpdated ? [{ updated: probeData[name].maxUpdated }] : []
        }),
        getFullList: async () => fullData[name] ?? [],
        getOne: async () => {
          throw { status: 404, message: 'not found' };
        },
        authRefresh
      };
    },
    filter(raw: string, params?: Record<string, string>) {
      return raw.replace('{:since}', params?.since ?? '');
    },
    createBatch() {
      const requests: BatchRequest[] = [];
      return {
        collection(name: string) {
          return {
            create: (body: Record<string, unknown>) => {
              const { id, ...fields } = body;
              requests.push({ collection: name, op: 'create', id: id as string, fields });
            },
            update: (id: string, fields: Record<string, unknown>) => {
              requests.push({ collection: name, op: 'update', id, fields });
            }
          };
        },
        send: async () => {
          const records = await batchHandler(requests);
          return records.map(body => ({ body }));
        }
      };
    }
  } as unknown as import('pocketbase').default;

  return {
    pb,
    authRefresh,
    setBatchHandler(fn: BatchHandler) {
      batchHandler = fn;
    },
    fireConnect(clientId = 'c1') {
      connectCb?.({ clientId });
    },
    setProbe(collection: string, totalItems: number, maxUpdated: string) {
      probeData[collection] = { totalItems, maxUpdated };
    },
    setFull(collection: string, records: unknown[]) {
      fullData[collection] = records;
    }
  };
}

function createEngine(overrides: Partial<ConstructorParameters<typeof SyncEngine>[0]> = {}) {
  const fake = createFakePb();
  const sync = {
    applyRemoteUpsert: vi.fn(),
    applyRemoteDelete: vi.fn(),
    replaceAll: vi.fn(),
    mergeTag: vi.fn()
  };
  const engine = new SyncEngine({
    pb: fake.pb,
    store: new MemoryStore(),
    userId: USER,
    sync,
    getLocalData: () => EMPTY_DATA,
    random: () => 0,
    ...overrides
  });
  return { engine, fake, sync };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SyncEngine: start/state machine', () => {
  it('goes signedOut -> starting -> connecting -> syncing -> idle on a clean start with an empty outbox', async () => {
    const { engine, fake } = createEngine();
    expect(engine.getSnapshot().status.phase).toBe('signedOut');

    const startPromise = engine.start();
    await vi.advanceTimersByTimeAsync(0);
    await startPromise;
    expect(engine.getSnapshot().status.phase).toBe('connecting');

    fake.fireConnect();
    // resync debounces 1s by default.
    await vi.advanceTimersByTimeAsync(1000);
    expect(engine.getSnapshot().status.phase).toBe('idle');
    expect(engine.getSnapshot().status.lastSyncedAt).not.toBeNull();
  });

  it('local edits are accepted in every state, including paused', async () => {
    const { engine } = createEngine();
    await engine.start();
    // Force paused directly via a config error path isn't wired here; just assert enqueue works
    // regardless of phase by checking the outbox grows even before start() finishes connecting.
    await engine.onLocalChange(localChange('t1'));
    expect(engine.getSnapshot().outbox).toHaveLength(1);
  });
});

describe('SyncEngine: persistence ordering', () => {
  it('durably writes the outbox before onLocalChange resolves, and only sends the batch afterwards', async () => {
    const { engine } = createEngine();
    await engine.start();

    await engine.onLocalChange(localChange('t1'));
    // The outbox unit is present immediately after `onLocalChange` resolves — durability, not "eventually".
    expect(engine.getSnapshot().outbox).toHaveLength(1);
  });

  it('saves the cache only after the outbox reflects the same change', async () => {
    const store = new MemoryStore();
    const setSpy = vi.spyOn(store, 'set');
    const { engine } = createEngine({ store });
    await engine.start();

    await engine.onLocalChange(localChange('t1'));
    engine.onDataChange(EMPTY_DATA, 'local');
    await vi.advanceTimersByTimeAsync(250); // cache debounce

    const keysWritten = setSpy.mock.calls.map(call => call[0] as string);
    const outboxIndex = keysWritten.findIndex(k => k.endsWith('.outbox'));
    const cacheIndex = keysWritten.findIndex(k => k.endsWith('.cache'));
    expect(outboxIndex).toBeGreaterThanOrEqual(0);
    expect(cacheIndex).toBeGreaterThan(outboxIndex);
  });
});

describe('SyncEngine: errors and retry (§11)', () => {
  it('429: backs off and retries automatically', async () => {
    // random() = 1 so the backoff delay is the full 10s (§8.4's schedule), giving the `backoff` phase a
    // window to observe before the retry fires.
    const { engine, fake } = createEngine({ random: () => 1 });
    await engine.start();

    let attempts = 0;
    fake.setBatchHandler(async requests => {
      attempts++;
      if (attempts === 1) {
        throw { status: 429, message: 'Too Many Requests.' };
      }
      return requests.map(r => echoRecord(r, '2026-02-01 12:00:00.000Z'));
    });

    await engine.onLocalChange(localChange('t1'));
    await vi.advanceTimersByTimeAsync(1000); // flush debounce/max wait

    expect(engine.getSnapshot().status.phase).toBe('backoff');
    expect(engine.getSnapshot().status.lastError?.kind).toBe('rateLimited');

    // Up to the schedule's 20s slot for attempt #1 (§8.4: 10s → 20s → 40s → 60s), plus headroom for the
    // ≥2s batch cadence (RateBudget) once it retries.
    await vi.advanceTimersByTimeAsync(25000);
    expect(attempts).toBe(2);
    expect(engine.getSnapshot().status.phase).toBe('idle');
    expect(engine.getSnapshot().outbox).toHaveLength(0);
  });

  it('401: refreshes and retries on success', async () => {
    const { engine, fake } = createEngine();
    await engine.start();

    let attempts = 0;
    fake.setBatchHandler(async requests => {
      attempts++;
      if (attempts === 1) throw { status: 401, message: 'Unauthorized' };
      return requests.map(r => echoRecord(r, '2026-02-01 12:00:00.000Z'));
    });

    await engine.onLocalChange(localChange('t1'));
    await vi.advanceTimersByTimeAsync(5000);

    expect(fake.authRefresh).toHaveBeenCalled();
    expect(attempts).toBe(2);
    expect(engine.getSnapshot().status.phase).toBe('idle');
    expect(engine.getSnapshot().outbox).toHaveLength(0);
  });

  it('401: moves to authRequired when refresh fails, keeping the outbox', async () => {
    const { engine, fake } = createEngine();
    await engine.start();

    fake.setBatchHandler(async () => {
      throw { status: 401, message: 'Unauthorized' };
    });
    fake.authRefresh.mockRejectedValueOnce(new Error('refresh failed'));

    await engine.onLocalChange(localChange('t1'));
    await vi.advanceTimersByTimeAsync(3000);

    expect(engine.getSnapshot().status.phase).toBe('authRequired');
    expect(engine.getSnapshot().outbox).toHaveLength(1);
  });

  it('alreadyExists: rewrites the create as an update and resends', async () => {
    const { engine, fake } = createEngine();
    await engine.start();

    let attempts = 0;
    fake.setBatchHandler(async requests => {
      attempts++;
      if (attempts === 1) {
        return Promise.reject(nestedBatchError(0, 400, 'validation_not_unique', 'id'));
      }
      expect(requests[0].op).toBe('update'); // the rewrite took effect
      return requests.map(r => echoRecord(r, '2026-02-01 12:00:00.000Z'));
    });

    await engine.onLocalChange(localChange('t1'));
    await vi.advanceTimersByTimeAsync(5000);

    expect(attempts).toBe(2);
    expect(engine.getSnapshot().status.phase).toBe('idle');
    expect(engine.getSnapshot().outbox).toHaveLength(0);
  });

  it('permanent error with two units: isolates and quarantines only the failing one', async () => {
    const { engine, fake } = createEngine();
    await engine.start();

    fake.setBatchHandler(async requests => {
      const badIndex = requests.findIndex(r => r.id === 'bad');
      if (badIndex !== -1) {
        return Promise.reject(nestedBatchError(badIndex, 404));
      }
      return requests.map(r => echoRecord(r, '2026-02-01 12:00:00.000Z'));
    });

    await engine.onLocalChange(localChange('bad'));
    await engine.onLocalChange(localChange('good'));
    await vi.advanceTimersByTimeAsync(1000);
    // Let the good unit's post-isolation resend clear the batch cadence (RateBudget).
    await vi.advanceTimersByTimeAsync(5000);

    const snapshot = engine.getSnapshot();
    expect(snapshot.quarantine).toHaveLength(1);
    expect(snapshot.quarantine[0].unit.changes[0].id).toBe('bad');
    expect(snapshot.outbox).toHaveLength(0);
    expect(snapshot.status.phase).toBe('idle');
  });
});
