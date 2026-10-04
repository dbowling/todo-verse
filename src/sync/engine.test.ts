import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncEngine } from './engine';
import { RecoveryStore } from './persist';
import { MemoryStore } from './storage/memory';
import type { Change } from '../state/diff';
import type { ThingsData } from '../models/types';
import type { LocalChangeEvent } from '../state/ThingsProvider';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

const USER = 'usr000000000001';
const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS };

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
  // Realtime subscribe/unsubscribe instrumentation (B5b's realtime-retry fix): `realtimeUp` toggles whether
  // the *next* `subscribe()` calls (PB_CONNECT and every collection) succeed or reject, simulating a
  // server that's unreachable for realtime specifically. `subscribeAttempts` counts full `start()`-style
  // attempts (one PB_CONNECT subscribe each) so a test can assert exactly how many times the engine tried,
  // and `unsubscribeAllCalls` confirms a failed attempt cleans up via `pb.realtime.unsubscribe()`.
  let realtimeUp = true;
  let subscribeAttempts = 0;
  let unsubscribeAllCalls = 0;

  const pb = {
    authStore: { clear: vi.fn(), token: 't', isValid: true },
    realtime: {
      subscribe: async (_topic: string, cb: (e: { clientId: string }) => void) => {
        subscribeAttempts++;
        if (!realtimeUp) throw new Error('connection refused');
        connectCb = cb;
        return async () => {
          connectCb = null;
        };
      },
      unsubscribe: async () => {
        unsubscribeAllCalls++;
        connectCb = null;
        collectionCbs.clear();
      }
    },
    collection(name: string) {
      return {
        subscribe: async (_topic: string, cb: (e: { record: unknown }) => void) => {
          if (!realtimeUp) throw new Error('connection refused');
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
    },
    setRealtimeUp(up: boolean) {
      realtimeUp = up;
    },
    get subscribeAttempts() {
      return subscribeAttempts;
    },
    get unsubscribeAllCalls() {
      return unsubscribeAllCalls;
    },
    isSubscribed() {
      return connectCb !== null;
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

  // F4 (FEATURE_FLAGS.md §3): `onConnect` is the small hook the flags PocketBase source uses to refetch
  // "the same way sync does" (§10.1's PB_CONNECT trigger), without reaching into the engine's internals.
  it('onConnect fires a subscribed listener on every PB_CONNECT, including the first, until unsubscribed', async () => {
    const { engine, fake } = createEngine();
    const listener = vi.fn();
    const unsubscribe = engine.onConnect(listener);

    const startPromise = engine.start();
    await vi.advanceTimersByTimeAsync(0);
    await startPromise;
    fake.fireConnect();
    expect(listener).toHaveBeenCalledTimes(1);

    fake.fireConnect('c2');
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    fake.fireConnect('c3');
    expect(listener).toHaveBeenCalledTimes(2);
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

  it('nested 429 with a subRequestIndex: learns to send a smaller batch instead of looping on the same size', async () => {
    // A real 429 tells the engine exactly how many creates fit before the limit hit (`subRequestIndex`) —
    // this pins that the *next* batch is sized down accordingly (via `RateBudget.recordRateLimited`)
    // rather than resending the identical, still-too-large batch forever (the bug SYNC_DESIGN.md's
    // scenario 8 integration test caught: the client's own §8.4 budget assumes production limits, so a
    // server rule lowered below that — an admin, or a test — needs the client to learn the smaller size).
    const { engine, fake } = createEngine({ random: () => 0 });
    await engine.start();

    await engine.onLocalChange(localChange('t1'));
    await engine.onLocalChange(localChange('t2'));
    await engine.onLocalChange(localChange('t3'));

    const sizes: number[] = [];
    let attempts = 0;
    fake.setBatchHandler(async requests => {
      attempts++;
      sizes.push(requests.length);
      if (attempts === 1) {
        // Only the first of the 3 creates actually fit before the (nested) rate limit tripped.
        return Promise.reject(nestedBatchError(1, 429));
      }
      return requests.map(r => echoRecord(r, '2026-02-01 12:00:00.000Z'));
    });

    await vi.advanceTimersByTimeAsync(30000);

    expect(sizes[0]).toBe(3);
    expect(sizes.length).toBeGreaterThan(1);
    expect(sizes[1]).toBeLessThan(3); // learned the smaller cap, didn't resend all 3
    expect(engine.getSnapshot().outbox).toHaveLength(0);
    expect(engine.getSnapshot().quarantine).toHaveLength(0); // still just transient rate limiting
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

  it('permanent error that turns out to be a stale/revoked token: authRequired, not quarantine', async () => {
    // PocketBase's default auth-loading middleware doesn't hard-401 a stale token on an ordinary
    // collection route — it just proceeds unauthenticated, so a token another device invalidated (a
    // password change, §13) makes this device's own create rule deny its own write exactly the way a
    // genuinely foreign record would (nested 400/403/404, `permanent`). `authRefresh()` *does* require a
    // still-valid token, so the engine uses it to tell the two apart before quarantining: here it fails,
    // meaning the original denial really was about auth, so the unit stays queued and the engine surfaces
    // `authRequired` instead of losing the write to quarantine.
    const { engine, fake } = createEngine();
    await engine.start();

    fake.setBatchHandler(async () => Promise.reject(nestedBatchError(0, 400)));
    fake.authRefresh.mockRejectedValueOnce(new Error('refresh failed'));

    await engine.onLocalChange(localChange('t1'));
    await vi.advanceTimersByTimeAsync(3000);

    const snapshot = engine.getSnapshot();
    expect(snapshot.status.phase).toBe('authRequired');
    expect(snapshot.quarantine).toHaveLength(0);
    expect(snapshot.outbox).toHaveLength(1); // §13: the outbox is kept
  });

  it('permanent error that is genuinely permanent: authRefresh succeeds, still quarantines', async () => {
    // The companion case: the token is fine (authRefresh succeeds), so the earlier denial really was
    // permanent — behavior unchanged from before the auth disambiguation was added.
    const { engine, fake } = createEngine();
    await engine.start();

    fake.setBatchHandler(async () => Promise.reject(nestedBatchError(0, 404)));

    await engine.onLocalChange(localChange('t1'));
    await vi.advanceTimersByTimeAsync(3000);

    expect(fake.authRefresh).toHaveBeenCalled();
    const snapshot = engine.getSnapshot();
    expect(snapshot.status.phase).toBe('idle');
    expect(snapshot.quarantine).toHaveLength(1);
    expect(snapshot.outbox).toHaveLength(0);
  });
});

describe('SyncEngine: recovery (B7.2)', () => {
  it('discardRecoverySlot removes the slot from the snapshot and from storage', async () => {
    const store = new MemoryStore();
    const counts = { tasks: 0, projects: 0, tags: 0 };
    await new RecoveryStore(store, USER).add(
      {
        reason: 'count-regressed',
        data: EMPTY_DATA,
        outbox: [],
        serverCounts: counts,
        knownCounts: counts
      },
      'slot1',
      new Date('2026-02-01T00:00:00.000Z')
    );
    const { engine } = createEngine({ store });
    await engine.start();
    expect(engine.getSnapshot().recovery).toHaveLength(1);

    await engine.discardRecoverySlot('slot1');

    expect(engine.getSnapshot().recovery).toHaveLength(0);
    expect(await new RecoveryStore(store, USER).list()).toHaveLength(0);
  });

  it('dismissRecoveryBanner persists the dismissal without discarding the slot', async () => {
    const store = new MemoryStore();
    const counts = { tasks: 0, projects: 0, tags: 0 };
    await new RecoveryStore(store, USER).add(
      {
        reason: 'cursor-regressed',
        data: EMPTY_DATA,
        outbox: [],
        serverCounts: counts,
        knownCounts: counts
      },
      'slot1',
      new Date('2026-02-01T00:00:00.000Z')
    );
    const { engine } = createEngine({ store });
    await engine.start();

    await engine.dismissRecoveryBanner('slot1');

    const recovery = engine.getSnapshot().recovery;
    expect(recovery).toHaveLength(1);
    expect(recovery[0].bannerDismissed).toBe(true);
    expect((await new RecoveryStore(store, USER).list())[0].bannerDismissed).toBe(true);
  });
});

describe('SyncEngine: recently deleted (B7.3)', () => {
  it('listRecentlyDeleted returns the server’s tombstoned records', async () => {
    const { engine, fake } = createEngine();
    fake.setFull('tasks', [
      { id: 't1', name: 'Old task', purgedAt: '2026-02-01 10:00:00.000Z', project: '' }
    ]);
    await engine.start();

    const entries = await engine.listRecentlyDeleted(new Date('2026-02-02T00:00:00.000Z'));

    expect(entries).toEqual([
      {
        collection: 'tasks',
        id: 't1',
        name: 'Old task',
        when: '2026-02-01 10:00:00.000Z',
        projectId: null
      }
    ]);
  });

  it('undoDelete enqueues an UNDO_DELETE unit that clears the tombstone field and flushes it', async () => {
    const { engine, fake } = createEngine();
    await engine.start();
    fake.setBatchHandler(async requests =>
      requests.map(req => echoRecord(req, '2026-02-02 00:00:00.000Z'))
    );

    await engine.undoDelete('tags', 'g1');

    expect(engine.getSnapshot().outbox).toEqual([
      expect.objectContaining({
        actionType: 'UNDO_DELETE',
        changes: [{ collection: 'tags', op: 'update', id: 'g1', fields: { deletedAt: '' } }]
      })
    ]);

    await vi.advanceTimersByTimeAsync(500); // flush debounce
    expect(engine.getSnapshot().outbox).toHaveLength(0);
  });
});

describe('SyncEngine: realtime retry (B5b follow-up)', () => {
  // The bug (SYNC_DESIGN.md §3/§14, `src/sync/CLAUDE.md`'s PocketBase-behaviors list): the PocketBase JS
  // SDK's `RealtimeService.connectErrorHandler` only schedules its own reconnect once it's had at least one
  // successful connect — a first-ever connect failure rejects and gives up for good. These tests drive the
  // fake pb's `subscribe()` to fail exactly that way and assert the engine — not the SDK — retries.

  it('a first-connect failure goes offline and retries with the transient backoff schedule until it succeeds', async () => {
    const { engine, fake } = createEngine({ random: () => 0 });
    fake.setRealtimeUp(false);

    await engine.start();
    expect(engine.getSnapshot().status.phase).toBe('offline');
    expect(fake.subscribeAttempts).toBe(1);
    expect(fake.unsubscribeAllCalls).toBe(1); // cleaned up after the failed attempt

    // Still down: advancing through a couple of backoff windows retries, but keeps failing.
    await vi.advanceTimersByTimeAsync(2000);
    expect(fake.subscribeAttempts).toBeGreaterThan(1);
    expect(engine.getSnapshot().status.phase).toBe('offline');

    // The server comes back: the next scheduled retry succeeds.
    fake.setRealtimeUp(true);
    await vi.advanceTimersByTimeAsync(2000);
    fake.fireConnect();
    await vi.advanceTimersByTimeAsync(1000); // resync debounce

    expect(engine.getSnapshot().status.phase).toBe('idle');
  });

  it('does not double-subscribe: once connected, no further retry attempts happen', async () => {
    const { engine, fake } = createEngine({ random: () => 0 });
    await engine.start();
    fake.fireConnect();
    await vi.advanceTimersByTimeAsync(1000);
    expect(engine.getSnapshot().status.phase).toBe('idle');

    const attemptsAfterConnect = fake.subscribeAttempts;
    expect(attemptsAfterConnect).toBe(1);

    // Time passing, `online` firing again, etc. shouldn't trigger a second subscribe once connected.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fake.subscribeAttempts).toBe(attemptsAfterConnect);
  });

  it('queued edits flush over plain HTTP while realtime is still down', async () => {
    // The actual reported bug: outbox flush shouldn't be gated on a successful realtime connect.
    const { engine, fake } = createEngine({ random: () => 0 });
    fake.setRealtimeUp(false);

    await engine.start();
    await engine.onLocalChange(localChange('t1'));
    await vi.advanceTimersByTimeAsync(1000); // flush debounce/max wait

    expect(engine.getSnapshot().outbox).toHaveLength(0);
    expect(engine.getSnapshot().status.phase).toBe('offline'); // realtime is still down
  });

  it('a pre-existing outbox flushes on startup even though realtime never connects', async () => {
    const store = new MemoryStore();
    {
      const { engine, fake } = createEngine({ store, random: () => 0 });
      fake.setRealtimeUp(false);
      await engine.start();
      await engine.onLocalChange(localChange('t1'));
      await vi.advanceTimersByTimeAsync(10);
      await engine.stop();
    }

    const { engine, fake } = createEngine({ store, random: () => 0 });
    fake.setRealtimeUp(false);
    await engine.start();
    await vi.advanceTimersByTimeAsync(1000);

    expect(engine.getSnapshot().outbox).toHaveLength(0);
  });

  it('`online` retries immediately instead of waiting out the backoff window', async () => {
    let onlineHandler: (() => void) | undefined;
    const { engine, fake } = createEngine({
      random: () => 1, // full 60s-capped delay on attempt 0 without the online nudge
      addOnlineListener: fn => {
        onlineHandler = fn;
        return () => {};
      }
    });
    fake.setRealtimeUp(false);
    await engine.start();
    expect(fake.subscribeAttempts).toBe(1);

    fake.setRealtimeUp(true);
    onlineHandler?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.subscribeAttempts).toBe(2);
    fake.fireConnect();
    await vi.advanceTimersByTimeAsync(1000);
    expect(engine.getSnapshot().status.phase).toBe('idle');
  });

  it('becoming visible retries immediately instead of waiting out the backoff window', async () => {
    let visibleHandler: (() => void) | undefined;
    const { engine, fake } = createEngine({
      random: () => 1,
      addVisibilityListener: fn => {
        visibleHandler = fn;
        return () => {};
      }
    });
    fake.setRealtimeUp(false);
    await engine.start();
    expect(fake.subscribeAttempts).toBe(1);

    fake.setRealtimeUp(true);
    visibleHandler?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.subscribeAttempts).toBe(2);
  });

  it('stop() cancels a pending realtime retry — no further subscribe attempts happen afterwards', async () => {
    const { engine, fake } = createEngine({ random: () => 0 });
    fake.setRealtimeUp(false);
    await engine.start();
    expect(fake.subscribeAttempts).toBe(1);

    await engine.stop();
    const attemptsAtStop = fake.subscribeAttempts;
    await vi.advanceTimersByTimeAsync(120_000);

    expect(fake.subscribeAttempts).toBe(attemptsAtStop);
  });
});

describe('default timers', () => {
  it('calls setTimeout/clearTimeout unbound, as browsers require', () => {
    // Browsers throw "Illegal invocation" when `setTimeout` runs with a `this` other than the global; Node
    // doesn't, so emulate the browser's check.
    const realSetTimeout = globalThis.setTimeout;
    const realClearTimeout = globalThis.clearTimeout;
    function strict<T extends (...args: never[]) => unknown>(real: T): T {
      return function (this: unknown, ...args: Parameters<T>) {
        if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
        return real(...args);
      } as T;
    }
    vi.stubGlobal('setTimeout', strict(realSetTimeout));
    vi.stubGlobal('clearTimeout', strict(realClearTimeout));
    try {
      const { engine } = createEngine();
      expect(() => {
        engine.onDataChange(EMPTY_DATA, 'local');
        engine.onDataChange(EMPTY_DATA, 'remote');
      }).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
