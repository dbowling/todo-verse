// One smoke integration test (B5b.3, SYNC_DESIGN.md §17.2 item 1's shape, minimal): a user signs in
// through `client.ts`, creates a task via `sendBatch` (`batch.ts`), and reads it back through the SDK
// directly (no engine/overlay yet — that's B5b.4). Confirms the whole real-server path (build the backend
// binary, start it, authenticate, batch-create, list) works end to end before anything pure-module-tested
// in B5a is wired up to a real PocketBase.
//
// Building the backend binary the first time can take a while (`go build`, cached afterwards by
// `pbServer.ts`), so this file gets a generous timeout; if `go` isn't on PATH, `startPbServer` throws a
// clear error explaining what's missing rather than hanging.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sendBatch } from '../batch';
import { generateId } from '../../state/id';
import { startPbServer, type PbServer, type PbUser } from './pbServer';

const TEST_TIMEOUT = 60000;

describe('sync smoke test (real PocketBase)', () => {
  let server: PbServer;
  let user: PbUser;

  beforeAll(async () => {
    server = await startPbServer();
    user = await server.createUser('smoke');
  }, TEST_TIMEOUT);

  afterAll(async () => {
    await server?.stop();
  }, TEST_TIMEOUT);

  it(
    'signs in, creates a task via sendBatch, and reads it back',
    async () => {
      const pb = await server.clientAs(user);
      expect(pb.authStore.isValid).toBe(true);
      expect(pb.authStore.record?.id).toBe(user.id);

      const taskId = generateId();
      const records = await sendBatch(pb, [
        {
          collection: 'tasks',
          op: 'create',
          id: taskId,
          fields: {
            user: user.id,
            name: 'Smoke test task',
            order: 'a0',
            status: 'new',
            when: 'anytime'
          }
        }
      ]);

      expect(records).toHaveLength(1);
      expect(records[0].id).toBe(taskId);
      expect((records[0] as { name?: string }).name).toBe('Smoke test task');

      const fetched = await pb.collection('tasks').getOne(taskId);
      expect(fetched.id).toBe(taskId);
      expect(fetched.name).toBe('Smoke test task');
      expect(fetched.user).toBe(user.id);
    },
    TEST_TIMEOUT
  );
});
