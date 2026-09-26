// Session handling (B6, SYNC_DESIGN.md §13/D8) against a real PocketBase, driven through headless
// `Device`s (`harness.ts`) exactly like `sync.int.test.ts`. Scenario 11b there already covers the
// "organic" path into `authRequired` (a password rotated elsewhere revokes the token, the outbox is kept,
// signing in again flushes it) — this file exercises the three methods B6 added on top of that: `logout()`,
// `logoutAndErase()` and `resumeAfterSignIn()`, plus the "a different user gets its own namespace" case
// that only a `SyncedApp`-level login screen (not the engine alone) can otherwise produce.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Device, waitFor } from './harness';
import { startPbServer, type PbServer } from './pbServer';
import { MemoryStore } from '../storage/memory';
import { CacheStore } from '../persist';
import { syncKey } from '../storage/types';

const TEST_TIMEOUT = 60000;
const FAST_ENGINE = { flushDebounceMs: 20, flushMaxWaitMs: 100, random: () => 0 };

describe('session handling (B6, real PocketBase)', () => {
  let server: PbServer;

  beforeEach(async () => {
    server = await startPbServer();
  }, TEST_TIMEOUT);

  afterEach(async () => {
    await server?.stop();
  }, TEST_TIMEOUT);

  it(
    'logout clears only the token — the cache and outbox are kept — and resumeAfterSignIn flushes it back in as the same user',
    async () => {
      const user = await server.createUser('logout');
      const pb = await server.clientAs(user);
      const store = new MemoryStore();
      const device = new Device({ pb, userId: user.id, store, engine: FAST_ENGINE });
      await device.start();
      await waitFor(() => device.engine.getSnapshot().status.phase === 'idle', {
        message: 'never reached idle before logging out'
      });

      const taskId = device.actions.createTask();
      device.actions.setItemName(taskId, 'Queued before logout');
      await device.flushDurability();
      // The cache write is debounced 250ms after `onDataChange` (§7); `stop()` (which `logout()` calls)
      // doesn't itself flush a pending one, matching real `pagehide` handling being a separate listener —
      // flush it explicitly here so the assertion below isn't racing that debounce.
      device.engine.flushCacheNow();

      await device.engine.logout();

      expect(pb.authStore.isValid).toBe(false);
      expect(device.engine.getSnapshot().status.phase).toBe('authRequired');
      // The write from just before logout is still queued — logout only clears the token (§13/D8).
      expect(device.engine.getSnapshot().outbox.length).toBeGreaterThan(0);
      const cache = await new CacheStore(store, user.id).load();
      expect(cache?.tasks.some(t => t.id === taskId)).toBe(true);

      // Sign back in as the same user and resume.
      await pb.collection('users').authWithPassword(user.email, user.password);
      await device.engine.resumeAfterSignIn();

      await waitFor(() => device.engine.getSnapshot().status.phase !== 'authRequired', {
        message: 'never left authRequired after signing back in'
      });
      const admin = await server.superuserClient();
      await waitFor(
        async () => {
          const record = await admin
            .collection('tasks')
            .getOne(taskId)
            .catch(() => null);
          return record?.name === 'Queued before logout';
        },
        { message: 'the write queued before logout never reached the server' }
      );

      await device.stop();
    },
    TEST_TIMEOUT
  );

  it(
    'logout and erase deletes the whole toverse.sync.v1.<userId>.* namespace',
    async () => {
      const user = await server.createUser('erase');
      const pb = await server.clientAs(user);
      const store = new MemoryStore();
      const device = new Device({ pb, userId: user.id, store, engine: FAST_ENGINE });
      await device.start();

      const taskId = device.actions.createTask();
      device.actions.setItemName(taskId, 'About to be erased');
      await device.flushDurability();
      await waitFor(async () => (await new CacheStore(store, user.id).load()) !== null, {
        message: 'the cache was never written before erasing'
      });
      expect(await store.keys(syncKey(user.id, 'outbox'))).not.toHaveLength(0);

      await device.engine.logoutAndErase();

      expect(pb.authStore.isValid).toBe(false);
      const remaining = await store.keys(`toverse.sync.v1.${user.id}.`);
      expect(remaining).toEqual([]);
      expect(await new CacheStore(store, user.id).load()).toBeNull();
    },
    TEST_TIMEOUT
  );

  it(
    'signing in as a different user gets its own separate namespace, untouched by the first',
    async () => {
      const userA = await server.createUser('userA');
      const userB = await server.createUser('userB');
      const store = new MemoryStore();

      const pbA = await server.clientAs(userA);
      const deviceA = new Device({ pb: pbA, userId: userA.id, store, engine: FAST_ENGINE });
      await deviceA.start();
      const taskA = deviceA.actions.createTask();
      deviceA.actions.setItemName(taskA, "A's task");
      await deviceA.flushDurability();
      await waitFor(
        async () => (await new CacheStore(store, userA.id).load())?.tasks.length === 1,
        {
          message: "A's cache was never written"
        }
      );
      await deviceA.stop();

      // A second device, a different user, sharing the same physical store (as two tabs/reloads on one
      // browser would) — its cache must start empty, never seeing A's data (D8's "own namespace").
      const pbB = await server.clientAs(userB);
      const deviceB = new Device({ pb: pbB, userId: userB.id, store, engine: FAST_ENGINE });
      await deviceB.start();
      await waitFor(() => deviceB.engine.getSnapshot().status.phase === 'idle', {
        message: "B's engine never reached idle"
      });

      expect(deviceB.data.tasks).toHaveLength(0);
      const cacheB = await new CacheStore(store, userB.id).load();
      expect(cacheB?.tasks ?? []).toHaveLength(0);

      // A's own keys are still there, unaffected by B ever having started against the same store.
      const keysA = await store.keys(`toverse.sync.v1.${userA.id}.`);
      expect(keysA.length).toBeGreaterThan(0);
      const cacheA = await new CacheStore(store, userA.id).load();
      expect(cacheA?.tasks.some(t => t.id === taskA)).toBe(true);

      await deviceB.stop();
    },
    TEST_TIMEOUT
  );
});
