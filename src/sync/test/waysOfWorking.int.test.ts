// F8 integration coverage (FEATURE_FLAGS.md §6, roadmap F8) against a real PocketBase server, the same
// pattern `flags.int.test.ts` (F4) uses. `createOptInWriter`'s fake-pb behavior (create vs. update vs.
// no-op delete) is already unit-tested in `src/flags/sources/optInWriter.test.ts`; this file is only for
// what needs a real server: the F6 API rules actually refusing an admin-only flag end to end, and a
// round trip through opt in -> opt out -> "Use default".

import { describe, expect, it } from 'vitest';
import { createOptInWriter } from '../../flags/sources/optInWriter';
import { startPbServer, type PbServer } from './pbServer';

const TEST_TIMEOUT = 60000;

describe('Ways of working live writer (F8, real PocketBase)', () => {
  it(
    'opts in, opts out, and "Use default" removes the override entirely',
    async () => {
      const server: PbServer = await startPbServer();
      try {
        const user = await server.createUser('waysofworking');
        const pb = await server.clientAs(user);
        const admin = await server.superuserClient();
        const writer = createOptInWriter(pb, user.id);

        const flagRecord = await admin
          .collection('feature_flags')
          .getFirstListItem('key = "view.kanban"');

        // Opt in: no override yet, so this creates one.
        await writer.setOverride('view.kanban', true);
        let override = await admin
          .collection('user_feature_flags')
          .getFirstListItem(`user = "${user.id}" && flag = "${flagRecord.id}"`);
        expect(override.enabled).toBe(true);

        // Opt out: an override already exists, so this updates it in place (same record id).
        await writer.setOverride('view.kanban', false);
        override = await admin.collection('user_feature_flags').getOne(override.id);
        expect(override.enabled).toBe(false);

        // "Use default": deletes the override outright, back to the system default.
        await writer.clearOverride('view.kanban');
        await expect(
          admin
            .collection('user_feature_flags')
            .getFirstListItem(`user = "${user.id}" && flag = "${flagRecord.id}"`)
        ).rejects.toThrow();
      } finally {
        await server.stop();
      }
    },
    TEST_TIMEOUT
  );

  it(
    'is refused by the server on an admin-only flag, even though the writer itself never checks',
    async () => {
      const server: PbServer = await startPbServer();
      try {
        const user = await server.createUser('waysofworking');
        const pb = await server.clientAs(user);
        const admin = await server.superuserClient();
        await admin
          .collection('feature_flags')
          .create({ key: 'view.adminonly', enabled: false, userOptIn: false });

        const writer = createOptInWriter(pb, user.id);

        await expect(writer.setOverride('view.adminonly' as never, true)).rejects.toThrow();

        const overrides = await admin.collection('user_feature_flags').getFullList();
        expect(overrides).toHaveLength(0);
      } finally {
        await server.stop();
      }
    },
    TEST_TIMEOUT
  );
});
