// F4 integration coverage (FEATURE_FLAGS.md §3, roadmap F4) against a real PocketBase server, the same
// pattern `session.int.test.ts`/`sync.int.test.ts` use (`test/pbServer.ts` + `test/harness.ts`'s `waitFor`).
// The pure merge logic (`mergeFlagRecords`) and the offline-tolerant fetch/cache/onConnect wiring are
// already unit-tested in `src/flags/sources/pocketbase.test.ts` against fakes; this file is only for what
// needs a real server: the system default, a user override winning over it, a superuser's live edit
// reaching the client through realtime, and an offline start using the cache.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFeatureFlagsSource } from '../../flags/sources/pocketbase';
import type { FlagValues } from '../../flags/evaluate';
import type { FlagMetaValues } from '../../flags/meta';
import { createClient } from '../client';
import { MemoryStore } from '../storage/memory';
import { syncKey } from '../storage/types';
import { waitFor } from './harness';
import { startPbServer, type PbServer } from './pbServer';

const TEST_TIMEOUT = 60000;

// F6: the seeded opt-in flags have a title/details (FEATURE_FLAGS.md §6) — every `values` snapshot
// below carries this same `meta`, since neither test changes userOptIn/title/details server-side.
const SEEDED_META: FlagMetaValues = {
  'view.kanban': {
    userOptIn: true,
    title: 'Board view',
    details:
      'See your to-dos as columns (Inbox, Today, Upcoming, Anytime, Someday and Done) and drag ' +
      'them between columns to reschedule. A quick way to plan your week at a glance.'
  },
  'view.eisenhower': {
    userOptIn: true,
    title: 'Priority matrix',
    details:
      'Sort your to-dos into a grid by urgency and importance, so the ones that are both stand out ' +
      'from the ones that are neither. Good for a quick gut-check on where to spend today.'
  },
  'item.commitments': {
    userOptIn: true,
    title: 'Commitments',
    details:
      'Mark a to-do or project as a promise. A commitment needs a deadline, shows a small ' +
      'badge wherever it appears, and sorts to the top of Today and of its project.'
  },
  // Admin-only (AF1, AE8): the server record has no title/details, and says so.
  'area.focus': { userOptIn: false, title: '', details: '' }
};

describe('feature flags PocketBase source (F4, real PocketBase)', () => {
  let server: PbServer;

  beforeEach(async () => {
    server = await startPbServer();
  }, TEST_TIMEOUT);

  afterEach(async () => {
    await server?.stop();
  }, TEST_TIMEOUT);

  it(
    'the system default (seeded off) applies with no user override',
    async () => {
      const user = await server.createUser('flags');
      const pb = await server.clientAs(user);
      const store = new MemoryStore();
      const values: Array<{ system: FlagValues; user: FlagValues; meta: FlagMetaValues }> = [];
      const source = createFeatureFlagsSource({
        pb,
        store,
        userId: user.id,
        onConnect: () => () => {},
        onValues: v => values.push(v)
      });

      await source.start();
      await waitFor(() => values.length > 0, { message: 'the initial fetch never applied' });
      expect(values.at(-1)).toEqual({
        system: {
          'view.kanban': false,
          'view.eisenhower': false,
          'item.commitments': false,
          'area.focus': false
        },
        user: {},
        meta: SEEDED_META
      });

      await source.stop();
    },
    TEST_TIMEOUT
  );

  it(
    'a user override wins over the system default',
    async () => {
      const user = await server.createUser('flags');
      const pb = await server.clientAs(user);
      const admin = await server.superuserClient();
      const flagRecord = await admin
        .collection('feature_flags')
        .getFirstListItem('key = "view.kanban"');
      await admin
        .collection('user_feature_flags')
        .create({ user: user.id, flag: flagRecord.id, enabled: true });

      const store = new MemoryStore();
      const values: Array<{ system: FlagValues; user: FlagValues; meta: FlagMetaValues }> = [];
      const source = createFeatureFlagsSource({
        pb,
        store,
        userId: user.id,
        onConnect: () => () => {},
        onValues: v => values.push(v)
      });

      await source.start();
      await waitFor(() => values.at(-1)?.user['view.kanban'] === true, {
        message: 'the user override never applied'
      });
      // The system default is still `false` underneath — `evaluate.ts` is what actually picks the user
      // tier over it; this module only needs to hand both tiers over correctly.
      expect(values.at(-1)).toEqual({
        system: {
          'view.kanban': false,
          'view.eisenhower': false,
          'item.commitments': false,
          'area.focus': false
        },
        user: { 'view.kanban': true },
        meta: SEEDED_META
      });

      await source.stop();
    },
    TEST_TIMEOUT
  );

  it(
    'a superuser flipping the system default reaches the client live, and logging out and erasing removes the cached flags key',
    async () => {
      const user = await server.createUser('flags');
      const pb = await server.clientAs(user);
      const admin = await server.superuserClient();
      const store = new MemoryStore();
      const values: Array<{ system: FlagValues; user: FlagValues; meta: FlagMetaValues }> = [];
      const source = createFeatureFlagsSource({
        pb,
        store,
        userId: user.id,
        onConnect: () => () => {},
        onValues: v => values.push(v)
      });

      await source.start();
      await waitFor(() => values.length > 0);
      expect(values.at(-1)?.system['view.kanban']).toBe(false);

      const flagRecord = await admin
        .collection('feature_flags')
        .getFirstListItem('key = "view.kanban"');
      await admin.collection('feature_flags').update(flagRecord.id, { enabled: true });

      await waitFor(() => values.at(-1)?.system['view.kanban'] === true, {
        message: 'the live flip from the superuser never reached the client'
      });

      // F4's namespace requirement: the cache this source wrote lives under the same
      // `toverse.sync.v1.<userId>.*` prefix `SyncEngine.logoutAndErase()` deletes wholesale (§13/D8) — it
      // must actually be there for that guarantee to mean anything.
      expect(await store.get(syncKey(user.id, 'flags'))).not.toBeUndefined();
      await store.delete(syncKey(user.id, 'flags'));
      expect(await store.get(syncKey(user.id, 'flags'))).toBeUndefined();

      await source.stop();
    },
    TEST_TIMEOUT
  );

  it(
    'an offline start uses the cached values instead of failing',
    async () => {
      const user = await server.createUser('flags');
      const store = new MemoryStore();
      await store.set(syncKey(user.id, 'flags'), {
        schemaVersion: 2,
        fetchedAt: new Date().toISOString(),
        system: { 'view.kanban': true, 'view.eisenhower': false },
        user: {},
        meta: SEEDED_META
      });

      // Nothing is listening on this port — stands in for "no network", the same way a real app would
      // start offline. `start()` must not throw even though every fetch/subscribe attempt fails.
      const offlinePb = createClient({ baseUrl: 'http://127.0.0.1:1' });
      const values: Array<{ system: FlagValues; user: FlagValues; meta: FlagMetaValues }> = [];
      const source = createFeatureFlagsSource({
        pb: offlinePb,
        store,
        userId: user.id,
        onConnect: () => () => {},
        onValues: v => values.push(v)
      });

      await expect(source.start()).resolves.toBeUndefined();
      expect(values).toEqual([
        { system: { 'view.kanban': true, 'view.eisenhower': false }, user: {}, meta: SEEDED_META }
      ]);

      await source.stop();
    },
    TEST_TIMEOUT
  );
});
