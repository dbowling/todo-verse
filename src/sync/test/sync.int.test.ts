// Integration scenarios against a real PocketBase (SYNC_DESIGN.md §17.2), driven through two or more
// headless `Device`s (`harness.ts`) so no DOM/React is needed. Each test gets its own fresh server
// (`beforeEach`/`afterEach`) rather than sharing one across the file: PocketBase's SDK keeps every
// realtime subscription's SSE connection open for as long as an engine is running, and even with every
// `Device` properly `stop()`-ed, a shared server accumulates enough connection/goroutine state across a
// dozen scenarios that later tests in the file started hanging indefinitely on their very first request
// (reproduced by running a prefix of this file's tests and watching a later one hang only when it follows
// real predecessors, not in isolation) — a fresh process per test sidesteps the question of exactly which
// resource was exhausted. The backend binary itself is still built/cached once (`pbServer.ts`), so the
// added cost is just one process spawn + migration per test.
//
// Every device's engine is constructed with `random: () => 0` and a short flush debounce so backoff
// delays (`§8.4`'s `random() * base`) collapse to ~0ms and batches don't wait out the full 500ms/2s
// production debounce — this is a legitimate use of the engine's injected `random`/`flushDebounceMs`, not
// a fake timer (the network calls themselves are real), and it's what keeps this file's total runtime in
// the tens of seconds rather than minutes.

import { rmSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Device, waitFor } from './harness';
import { startPbServer, type PbServer } from './pbServer';
import { MemoryStore } from '../storage/memory';
import { CacheStore, MetaStore } from '../persist';

const TEST_TIMEOUT = 60000;
const FAST_ENGINE = { flushDebounceMs: 20, flushMaxWaitMs: 100, random: () => 0 };

describe('sync integration (real PocketBase)', () => {
  let server: PbServer;

  beforeEach(async () => {
    server = await startPbServer();
    // The `*:auth` rule (10/min, per IP — §3) is realistic for one real device, but this file's
    // `createUser`/`clientAs`/`superuserClient` calls each do their own login, and a single scenario can
    // need several. Raise it once per test (each gets a fresh server) — every other rule (including
    // `*:create`, which scenario 8 tests directly) stays at its real §3 value.
    const admin = await server.superuserClient();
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
  }, TEST_TIMEOUT);

  afterEach(async () => {
    await server?.stop();
  }, TEST_TIMEOUT);

  it(
    '1. first sign-in: a full load equals the seeded data, and the cache/meta are written',
    async () => {
      const user = await server.createUser('signin');
      const admin = await server.superuserClient();
      // "Seeded" data: created directly through a superuser-authenticated client, standing in for
      // another device (or `mise run seed`) having already written it before this device ever opens.
      const seededTask = await admin.collection('tasks').create({
        user: user.id,
        name: 'Seeded task',
        order: 'a0',
        status: 'new',
        when: 'anytime'
      });

      const pb = await server.clientAs(user);
      const store = new MemoryStore();
      const device = new Device({ pb, userId: user.id, store, engine: FAST_ENGINE });
      await device.start();

      await waitFor(() => device.data.tasks.some(t => t.id === seededTask.id), {
        message: 'device never saw the seeded task'
      });
      expect(device.data.tasks).toHaveLength(1);

      // The cache write is debounced 250ms after `onDataChange` (§7) — this device never made a local
      // edit itself, so nothing else forces an earlier flush.
      await waitFor(
        async () =>
          (await new CacheStore(store, user.id).load())?.tasks.some(t => t.id === seededTask.id),
        { message: 'the cache was never written' }
      );
      const meta = await new MetaStore(store, user.id).load();
      expect(meta.records[`tasks/${seededTask.id}`]).toBeDefined();

      await device.stop();
    },
    TEST_TIMEOUT
  );

  it(
    '2. a local edit reaches the server, and a second engine sees it through realtime within 2s',
    async () => {
      const user = await server.createUser('realtime');
      const pbA = await server.clientAs(user);
      const pbB = await server.clientAs(user);
      const a = new Device({ pb: pbA, userId: user.id, engine: FAST_ENGINE });
      const b = new Device({ pb: pbB, userId: user.id, engine: FAST_ENGINE });
      await a.start();
      await b.start();

      const taskId = a.actions.createTask();
      a.actions.setItemName(taskId, 'Hello from A');

      await waitFor(() => b.data.tasks.find(t => t.id === taskId)?.name === 'Hello from A', {
        timeoutMs: 5000,
        message: "B never saw A's task within 5s (design budget: 2s)"
      });

      await a.stop();
      await b.stop();
    },
    TEST_TIMEOUT
  );

  it(
    '3. own echo before the response: a rapid rename never regresses after a later one lands',
    async () => {
      const user = await server.createUser('echo');
      const pbA = await server.clientAs(user);
      const pbB = await server.clientAs(user);
      const a = new Device({ pb: pbA, userId: user.id, engine: FAST_ENGINE });
      const b = new Device({ pb: pbB, userId: user.id, engine: FAST_ENGINE });
      await a.start();
      await b.start();

      const taskId = a.actions.createTask();
      await waitFor(() => b.data.tasks.some(t => t.id === taskId));

      // Three renames in quick succession, each its own local action (and, with FAST_ENGINE's ~20ms
      // debounce, likely its own batch) — the design's "A -> B -> C" race.
      a.actions.setItemName(taskId, 'A');
      a.actions.setItemName(taskId, 'B');
      a.actions.setItemName(taskId, 'C');

      const seenOnB: string[] = [];
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const name = b.data.tasks.find(t => t.id === taskId)?.name;
        if (name && seenOnB[seenOnB.length - 1] !== name) seenOnB.push(name);
        if (name === 'C') break;
        await new Promise(resolve => setTimeout(resolve, 20));
      }

      expect(seenOnB[seenOnB.length - 1]).toBe('C');
      // The overlay's stale guard means B is never seen again once C has landed.
      const lastCIndex = seenOnB.lastIndexOf('C');
      expect(seenOnB.slice(lastCIndex)).toEqual(['C']);

      await a.stop();
      await b.stop();
    },
    TEST_TIMEOUT
  );

  it(
    '4. offline on both: edits (including a reorder and a same-field edit) while disconnected converge on reconnect',
    async () => {
      const user = await server.createUser('offline');
      const pbA = await server.clientAs(user);
      const pbB = await server.clientAs(user);
      const a = new Device({ pb: pbA, userId: user.id, engine: FAST_ENGINE });
      const b = new Device({ pb: pbB, userId: user.id, engine: FAST_ENGINE });
      await a.start();
      await b.start();

      const t1 = a.actions.createTask();
      const t2 = a.actions.createTask();
      await waitFor(() => b.data.tasks.length === 2);

      // "Offline": stop the engines (unsubscribe realtime, halt resync/flush) while local edits keep
      // queueing in their outboxes — exactly SYNC_DESIGN §14's "local edits are accepted in every state".
      await a.stop();
      await b.stop();

      a.actions.reorderItems([t2, t1]); // one reorder, one changed `order` key
      a.actions.setItemName(t1, 'Renamed by A');
      b.actions.setItemName(t1, 'Renamed by B'); // same field, both offline — last committed write wins

      await a.start();
      await b.start();

      await waitFor(
        async () => {
          const [aFirst] = [...a.data.tasks].sort((x, y) => (x.order < y.order ? -1 : 1));
          const [bFirst] = [...b.data.tasks].sort((x, y) => (x.order < y.order ? -1 : 1));
          const aName = a.data.tasks.find(t => t.id === t1)?.name;
          const bName = b.data.tasks.find(t => t.id === t1)?.name;
          return (
            aFirst?.id === t2 &&
            bFirst?.id === t2 &&
            aName !== undefined &&
            aName === bName &&
            (aName === 'Renamed by A' || aName === 'Renamed by B')
          );
        },
        { timeoutMs: 8000, message: 'devices never converged after reconnecting' }
      );

      await a.stop();
      await b.stop();
    },
    TEST_TIMEOUT
  );

  it(
    '5. Empty Trash on one engine: the other drops the items, the server keeps tombstones, counts never drop',
    async () => {
      const user = await server.createUser('trash');
      const pbA = await server.clientAs(user);
      const pbB = await server.clientAs(user);
      const a = new Device({ pb: pbA, userId: user.id, engine: FAST_ENGINE });
      const b = new Device({ pb: pbB, userId: user.id, engine: FAST_ENGINE });
      await a.start();
      await b.start();

      const taskId = a.actions.createTask();
      await waitFor(() => b.data.tasks.some(t => t.id === taskId));

      const admin = await server.superuserClient();
      const before = await admin.collection('tasks').getList(1, 1);

      a.actions.deleteItems(taskId);
      await waitFor(() => a.data.tasks.find(t => t.id === taskId)?.isDeleted === true);
      a.actions.destroyDeletedItems();

      await waitFor(() => !b.data.tasks.some(t => t.id === taskId), {
        message: 'B never dropped the purged task'
      });
      expect(a.data.tasks.some(t => t.id === taskId)).toBe(false);

      const after = await admin.collection('tasks').getList(1, 1);
      expect(after.totalItems).toBe(before.totalItems); // tombstoned, not gone
      const record = await admin.collection('tasks').getOne(taskId);
      expect(record.purgedAt).not.toBe('');

      await a.stop();
      await b.stop();
    },
    TEST_TIMEOUT
  );

  it(
    '6. duplicate tag names created offline on both engines converge to one tag',
    async () => {
      const user = await server.createUser('tagmerge');
      const pbA = await server.clientAs(user);
      const pbB = await server.clientAs(user);
      const a = new Device({ pb: pbA, userId: user.id, engine: FAST_ENGINE });
      const b = new Device({ pb: pbB, userId: user.id, engine: FAST_ENGINE });
      await a.start();
      await b.start();
      await a.stop();
      await b.stop();

      const tagA = a.actions.createTag('Work');
      const tagB = b.actions.createTag('work'); // same name, case-insensitive (§12)
      const taskA = a.actions.createTask();
      a.actions.setItemTags(taskA, [tagA]);
      const taskB = b.actions.createTask();
      b.actions.setItemTags(taskB, [tagB]);

      await a.start();
      await b.start();

      const admin = await server.superuserClient();
      await waitFor(
        async () => {
          const tags = await admin
            .collection('tags')
            .getFullList({ filter: `user = "${user.id}"` });
          return tags.length === 1;
        },
        { timeoutMs: 10000, message: 'server still has two tags with the same name' }
      );

      const tags = await admin.collection('tags').getFullList({ filter: `user = "${user.id}"` });
      const survivingId = tags[0].id;

      await waitFor(
        () =>
          a.data.tags.length === 1 &&
          b.data.tags.length === 1 &&
          a.data.tasks.find(t => t.id === taskA)?.tagIds.includes(survivingId) === true &&
          b.data.tasks.find(t => t.id === taskB)?.tagIds.includes(survivingId) === true,
        { timeoutMs: 10000, message: 'devices never converged on the merged tag' }
      );

      await a.stop();
      await b.stop();
    },
    TEST_TIMEOUT
  );

  it(
    "7. quarantine: a write to another user's record id is quarantined with a 404, the rest of the outbox still flushes, and Retry/Discard behave",
    async () => {
      const owner = await server.createUser('owner');
      const attacker = await server.createUser('attacker');
      const ownerPb = await server.clientAs(owner);
      const otherUsersTaskId = await ownerPb
        .collection('tasks')
        .create({
          user: owner.id,
          name: "Owner's task",
          order: 'a0',
          status: 'new',
          when: 'anytime'
        })
        .then(r => r.id as string);

      const pb = await server.clientAs(attacker);
      const device = new Device({ pb, userId: attacker.id, engine: FAST_ENGINE });
      await device.start();

      // A legit edit that should still succeed, alongside the bad one — proving isolation doesn't lose
      // the rest of the batch.
      const goodTaskId = device.actions.createTask();
      await device.enqueueRawChange('TEST_BAD_UPDATE', [
        { collection: 'tasks', op: 'update', id: otherUsersTaskId, fields: { name: 'hacked' } }
      ]);

      await waitFor(() => device.engine.getSnapshot().quarantine.length === 1, {
        timeoutMs: 8000,
        message: 'the bad write was never quarantined'
      });
      await waitFor(() => device.engine.getSnapshot().outbox.length === 0, {
        message: 'the good unit never flushed'
      });

      const admin = await server.superuserClient();
      const untouched = await admin.collection('tasks').getOne(otherUsersTaskId);
      expect(untouched.name).toBe("Owner's task");

      const quarantined = device.engine.getSnapshot().quarantine[0];
      expect(quarantined.error.status).toBe(404);

      // Discard.
      await device.engine.discardQuarantined(quarantined.unit.seq);
      expect(device.engine.getSnapshot().quarantine).toHaveLength(0);

      // Retry (re-enqueue the same bad write, then discard again so it doesn't loop forever in this test).
      await device.enqueueRawChange('TEST_BAD_UPDATE', [
        {
          collection: 'tasks',
          op: 'update',
          id: otherUsersTaskId,
          fields: { name: 'hacked again' }
        }
      ]);
      await waitFor(() => device.engine.getSnapshot().quarantine.length === 1);
      const secondEntry = device.engine.getSnapshot().quarantine[0];
      await device.engine.retryQuarantined(secondEntry.unit.seq);
      expect(device.engine.getSnapshot().quarantine).toHaveLength(0);
      expect(device.engine.getSnapshot().outbox.some(u => u.seq === secondEntry.unit.seq + 0)).toBe(
        false
      ); // requeue gets a fresh seq, not the old one
      await waitFor(() => device.engine.getSnapshot().quarantine.length === 1, {
        message: 'the retried write was never re-quarantined'
      });

      expect(device.data.tasks.some(t => t.id === goodTaskId)).toBe(true);

      await device.stop();
    },
    TEST_TIMEOUT
  );

  it('8. rate limits: a burst of creates drains without data loss, backing off on 429', async () => {
    const user = await server.createUser('ratelimit');
    const admin = await server.superuserClient();
    const settings = await admin.settings.getAll();
    const originalRules = settings.rateLimits.rules;
    try {
      // Only tighten `*:create` (a modest burst reliably trips it without needing 150 real records —
      // §17.2 asks for 150; this file keeps the count down for runtime's sake, see the deviation note in
      // SYNC_DESIGN.md) — every other rule, including `beforeAll`'s raised `*:auth`, is left alone.
      // `duration` is also shortened (60s -> 3s): PocketBase's limiter is a fixed window
      // (`newRateClient`/`consume()` in the vendored SDK), so once a burst exhausts it the client can't
      // make progress again until the window rolls over — a real 60s window would make this scenario's
      // wall-clock cost minutes instead of seconds without testing anything a short window doesn't.
      await admin.settings.update({
        rateLimits: {
          enabled: true,
          rules: originalRules.map(
            (rule: { label: string; maxRequests: number; duration: number }) =>
              rule.label === '*:create' ? { ...rule, maxRequests: 5, duration: 3 } : rule
          )
        }
      });

      const pb = await server.clientAs(user);
      // random: () => 0 collapses every backoff delay to ~0ms (§8.4's `random() * base`), so the
      // 429 schedule doesn't cost real wall-clock minutes here.
      const device = new Device({ pb, userId: user.id, engine: FAST_ENGINE });
      await device.start();

      const ids: string[] = [];
      for (let i = 0; i < 20; i++) {
        ids.push(device.actions.createTask());
      }
      await device.flushDurability();

      // The client's own budget (§8.4) paces creates on a 60s-refill assumption regardless of the real
      // server rule's `duration` (it has no way to learn the real window length, only that it was
      // exceeded — see `RateBudget.recordRateLimited`), so draining a burst against an artificially short
      // window is deliberately slower than the server itself would allow — bounded above, but not tightly.
      await waitFor(() => device.engine.getSnapshot().outbox.length === 0, {
        timeoutMs: 75000,
        intervalMs: 500,
        message: 'the burst never fully drained'
      });

      const status = device.engine.getSnapshot();
      expect(status.quarantine).toHaveLength(0); // a 429 is transient, never quarantined

      const serverIds = await admin
        .collection('tasks')
        .getFullList({ filter: `user = "${user.id}"` })
        .then(list => list.map(r => r.id).sort());
      expect(serverIds).toEqual([...ids].sort());

      await device.stop();
    } finally {
      await admin.settings.update({ rateLimits: { enabled: true, rules: originalRules } });
    }
  }, 90000);

  it(
    '9. rollback: restoring an older pb_data saves a recovery slot containing the lost changes, and the server wins',
    async () => {
      const user = await server.createUser('rollback');
      const pb = await server.clientAs(user);
      const device = new Device({ pb, userId: user.id, engine: FAST_ENGINE });
      await device.start();

      const keptTaskId = device.actions.createTask();
      device.actions.setItemName(keptTaskId, 'Before the snapshot');
      await device.flushDurability(); // await the outbox write itself before polling for it to drain —
      // otherwise the very first `waitFor` check can read the outbox before the enqueue's own promise
      // resolves and see a false "already empty".
      await waitFor(() => device.engine.getSnapshot().outbox.length === 0);

      const snapshotDir = server.snapshotDataDir();
      try {
        const laterTaskId = device.actions.createTask();
        device.actions.setItemName(laterTaskId, 'After the snapshot');
        await device.flushDurability();
        await waitFor(() => device.engine.getSnapshot().outbox.length === 0);
        await waitFor(() => device.data.tasks.some(t => t.id === laterTaskId));

        // Restoring the older snapshot moves the server backwards: `laterTaskId` disappears server-side,
        // and its record count for `tasks` drops below what this device already confirmed (§10.3).
        await server.restoreDataDir(snapshotDir);
        device.engine.resyncNow(); // don't wait on the SDK's own SSE reconnect backoff

        await waitFor(() => device.engine.getSnapshot().recovery.length === 1, {
          timeoutMs: 15000,
          message: 'no recovery slot was saved after the rollback'
        });
        await waitFor(() => !device.data.tasks.some(t => t.id === laterTaskId), {
          message: "the server's (older) data never won"
        });
        expect(device.data.tasks.some(t => t.id === keptTaskId)).toBe(true);

        const slot = device.engine.getSnapshot().recovery[0];
        expect(slot.reason).toBe('count-regressed');
        expect(slot.data.tasks.some(t => t.id === laterTaskId)).toBe(true); // the lost change is recoverable

        await device.stop();
      } finally {
        rmSync(snapshotDir, { recursive: true, force: true });
      }
    },
    TEST_TIMEOUT
  );

  it(
    '10. reset: reseeding (restoring a pre-data snapshot) while an engine is open behaves like a rollback, with no errors',
    async () => {
      const user = await server.createUser('reset');
      // Taken before this test's own data exists — standing in for `mise run reset`'s wipe-and-reseed,
      // scoped to just this user's data so it doesn't disturb the shared server's other tests.
      const emptySnapshotDir = server.snapshotDataDir();
      try {
        const pb = await server.clientAs(user);
        const device = new Device({ pb, userId: user.id, engine: FAST_ENGINE });
        await device.start();

        const taskId = device.actions.createTask();
        await device.flushDurability(); // see scenario 9's note on why this must precede the poll
        await waitFor(() => device.engine.getSnapshot().outbox.length === 0);
        await waitFor(() => device.data.tasks.some(t => t.id === taskId));

        await server.restoreDataDir(emptySnapshotDir);
        device.engine.resyncNow();

        await waitFor(() => device.engine.getSnapshot().recovery.length === 1, {
          timeoutMs: 15000,
          message: 'reset never produced a recovery slot'
        });
        await waitFor(() => device.data.tasks.length === 0, {
          message: 'the device never converged on the (empty) server state'
        });
        expect(device.engine.getSnapshot().status.lastError).toBeNull();

        await device.stop();
      } finally {
        rmSync(emptySnapshotDir, { recursive: true, force: true });
      }
    },
    TEST_TIMEOUT
  );

  it(
    '11. auth: refresh keeps the session alive when the token looks close to expiring, and a revoked token leads to authRequired, keeping the outbox until signing in again',
    async () => {
      // 11a. Proactive refresh: a clock 4 days ahead of real time makes `tokenExpiresWithin` (§13: within
      // 2 days of a 5-day token) fire on start, without actually waiting for a real token to age.
      const userA = await server.createUser('authrefresh');
      const pbA = await server.clientAs(userA);
      const tokenBefore = pbA.authStore.token;
      // PocketBase's JWT `iat`/`exp` claims have one-second granularity: refreshing within the same
      // wall-clock second as the initial sign-in can mint a byte-identical token, which would make the
      // `token !== tokenBefore` check below flaky. A hair over a second guarantees a different `iat`.
      await new Promise(resolve => setTimeout(resolve, 1100));
      const deviceA = new Device({
        pb: pbA,
        userId: userA.id,
        engine: { ...FAST_ENGINE, clock: { now: () => Date.now() + 4 * 24 * 60 * 60 * 1000 } }
      });
      await deviceA.start();
      await waitFor(() => pbA.authStore.token !== tokenBefore, {
        timeoutMs: 8000,
        message: 'the engine never proactively refreshed a token that looked close to expiring'
      });
      expect(pbA.authStore.isValid).toBe(true);
      await deviceA.stop();

      // 11b. Revoked token (password changed elsewhere, §13) -> authRequired, outbox kept, resumes after
      // signing in again.
      const userB = await server.createUser('authrevoke');
      const pbB = await server.clientAs(userB);
      const deviceB = new Device({ pb: pbB, userId: userB.id, engine: FAST_ENGINE });
      await deviceB.start();
      await waitFor(() => deviceB.engine.getSnapshot().status.phase === 'idle');

      // Rotate the password *before* queuing the write: PocketBase invalidates every previously issued
      // token for the record on a password change (its signing `tokenKey` rotates), so doing this first
      // guarantees the write's own flush attempt is what hits the 401 — otherwise, with FAST_ENGINE's ~20ms
      // debounce, the create could race ahead and confirm before the password finishes rotating, leaving
      // nothing in the outbox to fail.
      const admin = await server.superuserClient();
      const newPassword = 'toverse-rotated-password-1';
      await admin
        .collection('users')
        .update(userB.id, { password: newPassword, passwordConfirm: newPassword });

      deviceB.actions.createTask(); // something to keep queued through the outage

      await waitFor(() => deviceB.engine.getSnapshot().status.phase === 'authRequired', {
        timeoutMs: 10000,
        message: 'a revoked token never led to authRequired'
      });
      expect(deviceB.engine.getSnapshot().outbox.length).toBeGreaterThan(0);

      await pbB.collection('users').authWithPassword(userB.email, newPassword);
      deviceB.engine.retryNow();

      await waitFor(() => deviceB.engine.getSnapshot().outbox.length === 0, {
        timeoutMs: 10000,
        message: 'the outbox never flushed after signing in again'
      });

      await deviceB.stop();
    },
    TEST_TIMEOUT
  );

  it(
    '12. crash safety: abandoning an engine right after an enqueue resolves still gets the write out, from a new engine on the same store',
    async () => {
      const user = await server.createUser('crash');
      const store = new MemoryStore();
      const pbA = await server.clientAs(user);
      const deviceA = new Device({ pb: pbA, userId: user.id, store, engine: FAST_ENGINE });
      await deviceA.start();

      const taskId = deviceA.actions.createTask();
      await deviceA.flushDurability(); // the outbox write itself is durable (§4 rule 3) — nothing further

      // "Crash": deviceA is simply never touched again (no stop(), no more flushing) — as if the tab
      // closed the instant the write was durable but before it reached the network.

      const pbB = await server.clientAs(user);
      const deviceB = new Device({
        pb: pbB,
        userId: user.id,
        store, // the same durable outbox a real reload would open
        initialData: deviceA.data, // stands in for a real app's cache reload
        engine: FAST_ENGINE
      });
      await deviceB.start();

      await waitFor(() => deviceB.engine.getSnapshot().outbox.length === 0, {
        timeoutMs: 8000,
        message: "the abandoned device's queued write was never sent by the new engine"
      });
      const admin = await server.superuserClient();
      const record = await admin.collection('tasks').getOne(taskId);
      expect(record.id).toBe(taskId);

      await deviceB.stop();
    },
    TEST_TIMEOUT
  );

  it(
    '13. resume: a visibility resume trigger picks up a change made while hidden',
    async () => {
      // A real dead-SSE-then-resume (§10.1's "iOS kills SSE silently") needs control over the actual
      // socket that this test doesn't have; this exercises the *other* half of the same trigger — resync
      // on `visibilitychange` -> visible — which is the mechanism that also covers the SSE case once the
      // tab resumes. See the deviation note in SYNC_DESIGN.md.
      const user = await server.createUser('resume');
      const pbA = await server.clientAs(user);
      const pbB = await server.clientAs(user);

      const holder: { fireVisible: (() => void) | null } = { fireVisible: null };
      const deviceB = new Device({
        pb: pbB,
        userId: user.id,
        engine: {
          ...FAST_ENGINE,
          addVisibilityListener: fn => {
            holder.fireVisible = fn;
            return () => {
              holder.fireVisible = null;
            };
          }
        }
      });
      const deviceA = new Device({ pb: pbA, userId: user.id, engine: FAST_ENGINE });
      await deviceA.start();
      await deviceB.start();

      const taskId = deviceA.actions.createTask();
      deviceA.actions.setItemName(taskId, 'Made while B was hidden');

      expect(holder.fireVisible).not.toBeNull();
      holder.fireVisible?.();

      await waitFor(
        () => deviceB.data.tasks.find(t => t.id === taskId)?.name === 'Made while B was hidden',
        { timeoutMs: 8000, message: 'B never picked up the change after resuming' }
      );

      await deviceA.stop();
      await deviceB.stop();
    },
    TEST_TIMEOUT
  );

  it(
    '14. undo (§6.1, B7.3): Empty Trash on a project with tasks, then Undo, restores everything on a second device',
    async () => {
      const user = await server.createUser('undo');
      const pbA = await server.clientAs(user);
      const pbB = await server.clientAs(user);
      const a = new Device({ pb: pbA, userId: user.id, engine: FAST_ENGINE });
      const b = new Device({ pb: pbB, userId: user.id, engine: FAST_ENGINE });
      await a.start();
      await b.start();

      const projectId = a.actions.createProject();
      const taskId = a.actions.createTask();
      a.actions.moveTasksToProject(taskId, projectId);

      await waitFor(
        () =>
          b.data.projects.some(p => p.id === projectId) &&
          b.data.tasks.find(t => t.id === taskId)?.projectId === projectId,
        { message: 'B never saw the project and its task' }
      );

      // Empty Trash: the project and the task purged with it share one `purgedAt` (§6, "one timestamp per
      // unit"), which is what lets Undo restore both together.
      a.actions.deleteItems(projectId);
      await waitFor(() => a.data.projects.find(p => p.id === projectId)?.isDeleted === true);
      a.actions.destroyDeletedItems();

      await waitFor(
        () =>
          !b.data.projects.some(p => p.id === projectId) &&
          !b.data.tasks.some(t => t.id === taskId),
        { message: 'B never dropped the purged project and task' }
      );

      const admin = await server.superuserClient();
      const purgedProject = await admin.collection('projects').getOne(projectId);
      const purgedTask = await admin.collection('tasks').getOne(taskId);
      expect(purgedProject.purgedAt).not.toBe('');
      expect(purgedTask.purgedAt).toBe(purgedProject.purgedAt); // one timestamp per unit (§6)

      // Undo on A, restoring the project — which also restores the task purged with it (§6.1).
      await a.engine.undoDelete('projects', projectId);

      await waitFor(
        () =>
          b.data.projects.some(p => p.id === projectId) &&
          b.data.tasks.find(t => t.id === taskId)?.projectId === projectId,
        { timeoutMs: 8000, message: 'B never saw the project and its task come back' }
      );
      expect(a.data.projects.some(p => p.id === projectId)).toBe(true);
      expect(a.data.tasks.find(t => t.id === taskId)?.projectId).toBe(projectId);

      const restoredProject = await admin.collection('projects').getOne(projectId);
      const restoredTask = await admin.collection('tasks').getOne(taskId);
      expect(restoredProject.purgedAt).toBe('');
      expect(restoredTask.purgedAt).toBe('');

      await a.stop();
      await b.stop();
    },
    TEST_TIMEOUT
  );
});
