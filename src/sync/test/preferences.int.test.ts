// P3 integration coverage (PREFERENCES.md §5.5) against a real PocketBase: the `user_settings` singleton
// through two headless `Device`s (`harness.ts`, the same pattern as `sync.int.test.ts`). What needs a real
// server and two engines: that a preference reaches the other engine through the server-created record
// (PE1: its id is the user's id, so two devices can never create two), that an offline change queues and
// flushes on reconnect, and that two devices changing two different preferences offline keep both (PE5:
// an update sends only the changed field). The pure rules (diff, mappers, wire id rewrite, overlay,
// reducer) are unit-tested next to their modules.
//
// "Offline" is `stop()` + `start()`, as in `sync.int.test.ts` scenario 4: the engine halts while local
// edits keep queueing in its outbox.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type PocketBase from 'pocketbase';
import { Device, waitFor } from './harness';
import { startPbServer, type PbServer, type PbUser } from './pbServer';

const TEST_TIMEOUT = 60000;
const FAST_ENGINE = { flushDebounceMs: 20, flushMaxWaitMs: 100, random: () => 0 };

describe('preferences on two engines (P3, real PocketBase)', () => {
  let server: PbServer;
  let admin: PocketBase;
  let user: PbUser;
  let a: Device;
  let b: Device;

  beforeEach(async () => {
    server = await startPbServer();
    // `sync.int.test.ts` raises the `*:auth` rate limit for the same reason: several logins per test.
    admin = await server.superuserClient();
    const settings = await admin.settings.getAll();
    await admin.settings.update({
      rateLimits: {
        enabled: true,
        rules: settings.rateLimits.rules.map(
          (rule: { label: string; maxRequests: number; duration: number }) =>
            rule.label === '*:auth' ? { ...rule, maxRequests: 1000 } : rule
        )
      }
    });

    user = await server.createUser('prefs');
    a = new Device({ pb: await server.clientAs(user), userId: user.id, engine: FAST_ENGINE });
    b = new Device({ pb: await server.clientAs(user), userId: user.id, engine: FAST_ENGINE });
    await a.start();
    await b.start();
  }, TEST_TIMEOUT);

  afterEach(async () => {
    await a?.stop();
    await b?.stop();
    await server?.stop();
  }, TEST_TIMEOUT);

  /** The user's `user_settings` records as the server holds them: exactly one, with the user's id (PE1). */
  async function serverRecords() {
    return admin.collection('user_settings').getFullList({ filter: `user = "${user.id}"` });
  }

  it(
    'a fresh device starts on the defaults, and the server already holds the one record, id = user id',
    async () => {
      expect(a.data.settings).toEqual({ weekStartsOn: null, urgencyWindow: null });
      const records = await serverRecords();
      expect(records).toHaveLength(1);
      expect(records[0].id).toBe(user.id);
      expect(records[0].weekStartsOn).toBe('');
      expect(records[0].urgencyWindow).toBe('');
    },
    TEST_TIMEOUT
  );

  it(
    '(a) changing Week starts on on A appears on B, as an update to the one record',
    async () => {
      a.actions.setPreferences({ weekStartsOn: 0 });
      expect(a.data.settings.weekStartsOn).toBe(0); // applied at once, before any round trip

      await waitFor(() => b.data.settings.weekStartsOn === 0, {
        timeoutMs: 8000,
        message: 'B never saw the preference'
      });
      expect(b.data.settings.urgencyWindow).toBeNull();

      const records = await serverRecords();
      expect(records).toHaveLength(1);
      expect(records[0].id).toBe(user.id);
      expect(records[0].weekStartsOn).toBe('sunday');
      expect(records[0].urgencyWindow).toBe('');
    },
    TEST_TIMEOUT
  );

  it(
    'putting a preference back to the default ("Use default") clears it on the server and on B',
    async () => {
      a.actions.setPreferences({ weekStartsOn: 5 });
      await waitFor(() => b.data.settings.weekStartsOn === 5, { timeoutMs: 8000 });

      a.actions.setPreferences({ weekStartsOn: null });
      await waitFor(() => b.data.settings.weekStartsOn === null, {
        timeoutMs: 8000,
        message: 'B never saw the preference reset'
      });
      expect((await serverRecords())[0].weekStartsOn).toBe('');
    },
    TEST_TIMEOUT
  );

  it(
    '(b) a change made on A while offline queues, and reaches B once A reconnects',
    async () => {
      await a.stop();
      a.actions.setPreferences({ weekStartsOn: 6 });
      await a.flushDurability();
      expect(a.data.settings.weekStartsOn).toBe(6);

      // Nothing has gone out yet.
      expect((await serverRecords())[0].weekStartsOn).toBe('');
      expect(b.data.settings.weekStartsOn).toBeNull();

      await a.start();
      await waitFor(() => b.data.settings.weekStartsOn === 6, {
        timeoutMs: 8000,
        message: 'B never saw the queued preference'
      });
      expect(a.data.settings.weekStartsOn).toBe(6);

      const records = await serverRecords();
      expect(records).toHaveLength(1);
      expect(records[0].weekStartsOn).toBe('saturday');
    },
    TEST_TIMEOUT
  );

  it(
    '(c) A and B change two different preferences offline: after both reconnect, both keep both (PE5)',
    async () => {
      await a.stop();
      await b.stop();

      a.actions.setPreferences({ weekStartsOn: 6 });
      b.actions.setPreferences({ urgencyWindow: 7 });
      await a.flushDurability();
      await b.flushDurability();

      await a.start();
      await b.start();

      const both = (d: Device) =>
        d.data.settings.weekStartsOn === 6 && d.data.settings.urgencyWindow === 7;
      await waitFor(() => both(a) && both(b), {
        timeoutMs: 10000,
        message: `devices never kept both preferences: A=${JSON.stringify(a.data.settings)} B=${JSON.stringify(b.data.settings)}`
      });

      const records = await serverRecords();
      expect(records).toHaveLength(1);
      expect(records[0].id).toBe(user.id);
      expect(records[0].weekStartsOn).toBe('saturday');
      expect(records[0].urgencyWindow).toBe('7days');
      expect(await admin.collection('user_settings').getFullList()).toHaveLength(1);
    },
    TEST_TIMEOUT
  );
});
