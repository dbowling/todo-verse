// Unit tests for `createInbound` (B5b's realtime-retry fix): mainly that a failed `start()` never rejects
// and cleans up after itself, so `engine.ts`'s retry loop can call `start()` again without leaking stale
// listeners into the PocketBase SDK's own `RealtimeService` (see the module comment in `inbound.ts`).

import { describe, expect, it, vi } from 'vitest';
import { createInbound } from './inbound';
import type { Collection } from './types';

type ConnectCb = (e: { clientId: string }) => void;
type RecordCb = (e: { record: unknown }) => void;

function createFakeRealtimePb() {
  let connectCb: ConnectCb | null = null;
  const collectionCbs = new Map<string, RecordCb>();
  let up = true;
  let failAt: Collection | 'PB_CONNECT' | null = null; // fail this one specific subscribe call, others succeed
  const subscribeCalls: string[] = [];
  let unsubscribeAllCalls = 0;

  const pb = {
    realtime: {
      subscribe: async (_topic: string, cb: ConnectCb) => {
        subscribeCalls.push('PB_CONNECT');
        if (!up || failAt === 'PB_CONNECT') throw new Error('connection refused');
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
        subscribe: async (_topic: string, cb: RecordCb) => {
          subscribeCalls.push(name);
          if (!up || failAt === name) throw new Error('connection refused');
          collectionCbs.set(name, cb);
          return async () => {
            collectionCbs.delete(name);
          };
        }
      };
    }
  } as unknown as import('pocketbase').default;

  return {
    pb,
    setUp(v: boolean) {
      up = v;
    },
    failNextAt(collection: Collection | 'PB_CONNECT' | null) {
      failAt = collection;
    },
    fireConnect(clientId = 'c1') {
      connectCb?.({ clientId });
    },
    fireRecord(collection: Collection, record: unknown) {
      collectionCbs.get(collection)?.({ record });
    },
    isSubscribed(collection: Collection) {
      return collectionCbs.has(collection);
    },
    isConnectSubscribed() {
      return connectCb !== null;
    },
    get subscribeCalls() {
      return [...subscribeCalls];
    },
    get unsubscribeAllCalls() {
      return unsubscribeAllCalls;
    }
  };
}

describe('createInbound', () => {
  it('start() resolves true and subscribes PB_CONNECT plus every collection when the server is reachable', async () => {
    const fake = createFakeRealtimePb();
    const applyRecord = vi.fn();
    const onConnect = vi.fn();
    const inbound = createInbound({ pb: fake.pb, applyRecord, onConnect });

    const ok = await inbound.start();

    expect(ok).toBe(true);
    expect(fake.subscribeCalls).toEqual([
      'PB_CONNECT',
      'tasks',
      'projects',
      'tags',
      'user_settings'
    ]);
    expect(fake.isConnectSubscribed()).toBe(true);
    expect(fake.isSubscribed('tasks')).toBe(true);
    expect(fake.isSubscribed('user_settings')).toBe(true);

    fake.fireConnect('c1');
    expect(onConnect).toHaveBeenCalledWith('c1');

    fake.fireRecord('tasks', { id: 't1' });
    expect(applyRecord).toHaveBeenCalledWith('tasks', { id: 't1' });
  });

  it('start() resolves false (never rejects) and cleans up when the first subscribe fails', async () => {
    const fake = createFakeRealtimePb();
    fake.setUp(false);
    const inbound = createInbound({ pb: fake.pb, applyRecord: vi.fn(), onConnect: vi.fn() });

    await expect(inbound.start()).resolves.toBe(false);
    expect(fake.unsubscribeAllCalls).toBe(1);
    expect(fake.isConnectSubscribed()).toBe(false);
  });

  it('start() cleans up subscriptions that DID register when a later one in the sequence fails', async () => {
    const fake = createFakeRealtimePb();
    fake.failNextAt('projects'); // PB_CONNECT and `tasks` succeed, `projects` fails, `tags` never attempted
    const inbound = createInbound({ pb: fake.pb, applyRecord: vi.fn(), onConnect: vi.fn() });

    const ok = await inbound.start();

    expect(ok).toBe(false);
    expect(fake.subscribeCalls).toEqual(['PB_CONNECT', 'tasks', 'projects']);
    // The successful PB_CONNECT/`tasks` subscriptions are torn down via the broad `unsubscribe()`, not left
    // dangling in the SDK's own state for a later retry to double up on.
    expect(fake.unsubscribeAllCalls).toBe(1);
    expect(fake.isConnectSubscribed()).toBe(false);
    expect(fake.isSubscribed('tasks')).toBe(false);
  });

  it('a retried start() after a failure succeeds cleanly, with no leftover listeners firing twice', async () => {
    const fake = createFakeRealtimePb();
    fake.setUp(false);
    const applyRecord = vi.fn();
    const inbound = createInbound({ pb: fake.pb, applyRecord, onConnect: vi.fn() });

    expect(await inbound.start()).toBe(false);

    fake.setUp(true);
    expect(await inbound.start()).toBe(true);

    fake.fireRecord('tasks', { id: 't1' });
    // Exactly one listener registered for `tasks` — a leaked one from the failed attempt would double this.
    expect(applyRecord).toHaveBeenCalledTimes(1);
  });

  it('stop() unsubscribes everything and is safe to call more than once', async () => {
    const fake = createFakeRealtimePb();
    const inbound = createInbound({ pb: fake.pb, applyRecord: vi.fn(), onConnect: vi.fn() });
    await inbound.start();

    await inbound.stop();
    expect(fake.isConnectSubscribed()).toBe(false);
    expect(fake.isSubscribed('tasks')).toBe(false);

    await expect(inbound.stop()).resolves.toBeUndefined();
  });

  it('pauseForResync buffers events and resumeAfterResync replays them in arrival order', async () => {
    const fake = createFakeRealtimePb();
    const applied: Array<[Collection, unknown]> = [];
    const inbound = createInbound({
      pb: fake.pb,
      applyRecord: (collection, record) => applied.push([collection, record]),
      onConnect: vi.fn()
    });
    await inbound.start();

    inbound.pauseForResync();
    fake.fireRecord('tasks', { id: 't1' });
    fake.fireRecord('tasks', { id: 't2' });
    expect(applied).toHaveLength(0);

    inbound.resumeAfterResync();
    expect(applied).toEqual([
      ['tasks', { id: 't1' }],
      ['tasks', { id: 't2' }]
    ]);
  });
});
