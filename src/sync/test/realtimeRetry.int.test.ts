// Integration coverage for B5b's realtime-retry fix (SYNC_DESIGN.md §3/§14, `src/sync/CLAUDE.md`'s
// PocketBase-behaviors list): the PocketBase JS SDK's `RealtimeService.connectErrorHandler` only schedules
// its own reconnect once it's had at least one successful connect. A first-ever connect failure — exactly
// what an engine starting while the server is unreachable produces — used to reject and give up for good,
// with nothing short of an `online` event or a relaunch ever re-triggering it (confirmed against a real
// Tauri build during the A5 checkpoint, see SYNC_DESIGN.md).
//
// This drives a real PocketBase server (`pbServer.ts`) down and back up around a real `SyncEngine`
// (`harness.ts`'s `Device`), with no `online`/`visibilitychange` listeners wired up and no restart of the
// engine itself, so the only thing that can make it recover is the engine's own retry loop.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Device, waitFor } from './harness';
import { startPbServer, type PbServer } from './pbServer';

const TEST_TIMEOUT = 60000;
// Collapses backoff delays to ~0ms (§8.4's `random() * base`) so the retry loop hammers the down server
// immediately instead of waiting out the real 1s-60s schedule — a legitimate use of the injected `random`,
// not a fake timer (the network calls themselves are real); see `sync.int.test.ts`'s `FAST_ENGINE`.
const FAST_ENGINE = { flushDebounceMs: 20, flushMaxWaitMs: 100, random: () => 0 };

describe('realtime retry after a first-connect failure (B5b follow-up)', () => {
  let server: PbServer;

  beforeEach(async () => {
    server = await startPbServer();
  }, TEST_TIMEOUT);

  afterEach(async () => {
    await server?.stop();
  }, TEST_TIMEOUT);

  it(
    'an engine started while the server is down retries realtime on its own, flushes the queued edit once ' +
      'it comes back, and keeps receiving realtime events afterwards — with no `online` event and no restart',
    async () => {
      const user = await server.createUser('realtimeretry');
      const pb = await server.clientAs(user); // authenticate while the server is still reachable

      await server.kill(); // now genuinely unreachable — the cold-start scenario from the A5 checkpoint

      // No `addOnlineListener`/`addVisibilityListener` supplied: nothing here can nudge the retry except
      // the engine's own backoff timer.
      const device = new Device({ pb, userId: user.id, engine: FAST_ENGINE });
      await device.start();

      expect(device.engine.getSnapshot().status.phase).toBe('offline');

      const taskId = device.actions.createTask();
      device.actions.setItemName(taskId, 'Queued while realtime was down');
      await device.flushDurability(); // the outbox write is durable even though nothing can send it yet
      expect(device.engine.getSnapshot().outbox.length).toBeGreaterThan(0);

      await server.restart(); // same port, same `--dir` — the engine's listeners never changed

      await waitFor(() => device.engine.getSnapshot().outbox.length === 0, {
        timeoutMs: 15000,
        message: 'the queued edit never flushed once the server came back up'
      });

      const admin = await server.superuserClient();
      const record = await admin.collection('tasks').getOne(taskId);
      expect(record.name).toBe('Queued while realtime was down');

      // The flush alone doesn't prove realtime reconnected — confirm a change made elsewhere still arrives.
      await admin.collection('tasks').update(taskId, { name: 'Changed by another device' });
      await waitFor(
        () => device.data.tasks.find(t => t.id === taskId)?.name === 'Changed by another device',
        {
          timeoutMs: 10000,
          message: 'no realtime event arrived after the retried connect succeeded'
        }
      );

      await device.stop();
    },
    TEST_TIMEOUT
  );
});
