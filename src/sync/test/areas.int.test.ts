// AF7 integration coverage (AREAS_AND_OKRS.md §3.6) against a real PocketBase: areas as tags through two
// headless `Device`s (`harness.ts`, the same pattern as `preferences.int.test.ts`). What needs a real server
// and two engines: that `isArea`, a tag's `areaOrder` and a project's `areaOrder` map reach the other engine,
// that a drag inside one group is one project update that leaves the project's other group key alone, and
// that the duplicate-name tag merge (§12) keeps the area flag and rewrites the `areaOrder` keys. The pure
// rules (diff, mappers, outbox rewrite, reducer) are unit-tested next to their modules.
//
// "Offline" is `stop()` + `start()`, as in `sync.int.test.ts` scenario 4.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type PocketBase from 'pocketbase';
import { Device, waitFor } from './harness';
import { startPbServer, type PbServer, type PbUser } from './pbServer';

const TEST_TIMEOUT = 60000;
const FAST_ENGINE = { flushDebounceMs: 20, flushMaxWaitMs: 100, random: () => 0 };

describe('areas on two engines (AF7, real PocketBase)', () => {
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

    user = await server.createUser('areas');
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

  const projectAreaOrder = (device: Device, id: string) =>
    device.data.projects.find(p => p.id === id)?.areaOrder;

  it(
    'promoting a tag to an area, then dragging a project inside the group, reaches B; the other group key stays',
    async () => {
      const work = a.actions.createTag('Work');
      const home = a.actions.createTag('Home');
      const p1 = a.actions.createProject();
      const p2 = a.actions.createProject();
      const p3 = a.actions.createProject();
      a.actions.setItemTags(p1, [work, home]); // a multi-area project
      a.actions.setItemTags(p2, [work]);
      a.actions.setItemTags(p3, [work]);
      a.actions.setTagIsArea(work, true);
      a.actions.setTagIsArea(home, true);

      await waitFor(
        () => {
          const tag = b.data.tags.find(t => t.id === work);
          return (
            tag?.isArea === true &&
            tag.areaOrder !== null &&
            b.data.tags.find(t => t.id === home)?.isArea === true &&
            Object.keys(projectAreaOrder(b, p1) ?? {}).length === 2 &&
            projectAreaOrder(b, p3)?.[work] !== undefined
          );
        },
        { timeoutMs: 10000, message: 'B never saw the areas and the projects keys' }
      );
      expect(b.data.tags.find(t => t.id === work)!.areaOrder).toBe(
        a.data.tags.find(t => t.id === work)!.areaOrder
      );
      expect(projectAreaOrder(b, p1)).toEqual(projectAreaOrder(a, p1));

      const homeKeyBefore = projectAreaOrder(a, p1)![home];

      // Drag the last project of the Work group to the front: one project update.
      a.actions.reorderAreaProjects(work, [p3, p1, p2]);
      const after = projectAreaOrder(a, p3)![work];
      expect(after).not.toBe(projectAreaOrder(b, p3)![work]);

      await waitFor(
        () =>
          projectAreaOrder(b, p3)?.[work] === after &&
          projectAreaOrder(b, p1)?.[work] === projectAreaOrder(a, p1)![work] &&
          projectAreaOrder(b, p2)?.[work] === projectAreaOrder(a, p2)![work],
        { timeoutMs: 10000, message: 'B never saw the reordered group' }
      );
      expect(projectAreaOrder(a, p1)![home]).toBe(homeKeyBefore);
      expect(projectAreaOrder(b, p1)![home]).toBe(homeKeyBefore);

      // The server holds the same maps.
      const record = await admin.collection('projects').getOne(p1);
      expect(record.areaOrder).toEqual(projectAreaOrder(a, p1));
      const tagRecord = await admin.collection('tags').getOne(work);
      expect(tagRecord.isArea).toBe(true);
      expect(tagRecord.areaOrder).toBe(a.data.tags.find(t => t.id === work)!.areaOrder);
    },
    TEST_TIMEOUT
  );

  /** Both devices create a same-named tag while offline: `areaDevice` as an area carrying one project,
   * `plainDevice` as a plain tag. `first` is started (and synced) before the other, so it wins on the
   * server; the other's create collides and is merged (§12). */
  async function mergeScenario(first: 'area' | 'plain') {
    await a.stop();
    await b.stop();

    const areaTag = a.actions.createArea('Work');
    const areaProject = a.actions.createProject();
    a.actions.setItemTags(areaProject, [areaTag]);
    const plainTag = b.actions.createTag('work'); // same name, case-insensitive
    const plainProject = b.actions.createProject();
    b.actions.setItemTags(plainProject, [plainTag]);
    await a.flushDurability();
    await b.flushDurability();
    const localKey = projectAreaOrder(a, areaProject)![areaTag];
    expect(localKey).toBeDefined();

    const [firstDevice, secondDevice, firstTag] =
      first === 'area' ? [a, b, areaTag] : [b, a, plainTag];
    await firstDevice.start();
    await waitFor(
      async () => (await admin.collection('tags').getFullList()).some(t => t.id === firstTag),
      { timeoutMs: 10000, message: 'the first device never created its tag' }
    );
    await secondDevice.start();

    await waitFor(
      async () => {
        const tags = await admin.collection('tags').getFullList({ filter: `user = "${user.id}"` });
        return tags.length === 1;
      },
      { timeoutMs: 10000, message: 'server still has two tags with the same name' }
    );
    const [survivor] = await admin
      .collection('tags')
      .getFullList({ filter: `user = "${user.id}"` });
    expect(survivor.id).toBe(firstTag);

    return { survivor, areaProject, localKey, areaTag };
  }

  for (const first of ['area', 'plain'] as const) {
    it(
      `duplicate-named tags created offline, one an area, merge into one area (${first} device synced first)`,
      async () => {
        const { survivor, areaProject, localKey } = await mergeScenario(first);

        // The survivor ends up an area on the server, with a key (the dropped tag's, when the plain one won).
        await waitFor(
          async () => {
            const record = await admin.collection('tags').getOne(survivor.id);
            return record.isArea === true && record.areaOrder !== '';
          },
          { timeoutMs: 10000, message: 'the surviving tag never became an area on the server' }
        );
        if (first === 'plain') {
          const record = await admin.collection('tags').getOne(survivor.id);
          expect(record.areaOrder).toBe(a.data.tags.find(t => t.id === survivor.id)?.areaOrder);
        }

        // Both devices converge: one tag, an area, and the area project's key points at the survivor.
        await waitFor(
          () =>
            [a, b].every(device => {
              const tag = device.data.tags.find(t => t.id === survivor.id);
              return (
                device.data.tags.length === 1 &&
                tag?.isArea === true &&
                tag.areaOrder !== null &&
                projectAreaOrder(device, areaProject)?.[survivor.id] === localKey
              );
            }),
          { timeoutMs: 10000, message: 'devices never converged on the merged area' }
        );
        for (const device of [a, b]) {
          expect(Object.keys(projectAreaOrder(device, areaProject)!)).toEqual([survivor.id]);
        }
        const project = await admin.collection('projects').getOne(areaProject);
        expect(project.areaOrder).toEqual({ [survivor.id]: localKey });
      },
      TEST_TIMEOUT
    );
  }
});
