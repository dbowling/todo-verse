// E5/E6 integration coverage (VIEWS_SPEC.md §2.4/§2.5) against a real PocketBase: commitments and matrix
// drops through two headless `Device`s (`harness.ts`, the same pattern as `sync.int.test.ts`). What needs a
// real server and two engines: that a drop, a commit/uncommit and a reorder reach the other engine, and
// that each one is a single record update on the server (a superuser realtime subscription counts the
// `update` events per record, so "importance and deadline together" is visible as one event carrying both
// fields, not two). The pure rules (the drop planner, the reducer actions, one diff change per record) are
// unit-tested in `matrixDrop.test.ts`, `reducer.test.ts` and `src/state/commitments.wire.test.ts`.
//
// Each test gets a fresh server, as in `sync.int.test.ts` (see the comment there for why).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type PocketBase from 'pocketbase';
import { planReorder } from '../../components/ItemsList/reorder';
import { dropChanges, planMatrixDrop } from '../../components/EisenhowerMatrix/matrixDrop';
import type { Task } from '../../models/types';
import { Device, waitFor } from './harness';
import { startPbServer, type PbServer } from './pbServer';

const TEST_TIMEOUT = 60000;
const FAST_ENGINE = { flushDebounceMs: 20, flushMaxWaitMs: 100, random: () => 0 };

interface UpdateEvent {
  id: string;
  record: Record<string, unknown>;
}

describe('commitments and the matrix on two engines (E5/E6, real PocketBase)', () => {
  let server: PbServer;
  let a: Device;
  let b: Device;
  let admin: PocketBase;
  let updates: UpdateEvent[];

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

    const user = await server.createUser('matrix');
    a = new Device({
      pb: await server.clientAs(user),
      userId: user.id,
      engine: FAST_ENGINE
    });
    b = new Device({
      pb: await server.clientAs(user),
      userId: user.id,
      engine: FAST_ENGINE
    });
    await a.start();
    await b.start();
    updates = [];
  }, TEST_TIMEOUT);

  afterEach(async () => {
    await a?.stop();
    await b?.stop();
    await admin?.collection('tasks').unsubscribe('*');
    await server?.stop();
  }, TEST_TIMEOUT);

  /** Creates a task on A and waits until B has it, so the scenario starts from converged state. */
  async function seedTask(
    name: string,
    setup: (id: string) => void = () => {},
    ready: (task: Task) => boolean = () => true
  ): Promise<string> {
    const id = a.actions.createTask();
    a.actions.setItemName(id, name);
    setup(id);
    await waitFor(
      () => {
        const task = b.data.tasks.find(t => t.id === id);
        return task !== undefined && task.name === name && ready(task);
      },
      { timeoutMs: 8000, message: `B never converged on "${name}"` }
    );
    return id;
  }

  /** Starts counting the server's `update` events (after the seed has converged). */
  async function watchUpdates(): Promise<void> {
    await admin.collection('tasks').subscribe('*', event => {
      if (event.action === 'update') {
        updates.push({ id: event.record.id, record: event.record });
      }
    });
  }

  const updatesFor = (id: string) => updates.filter(update => update.id === id);

  /** Lets any straggler write or realtime event land before asserting an exact count. */
  const settle = () => new Promise(resolve => setTimeout(resolve, 500));

  const dayOf = (date: Date | null | undefined) => date?.toDateString();

  it(
    'a matrix drop changing importance and deadline reaches B as one record update per item',
    async () => {
      const today = new Date();
      today.setHours(12, 0, 0, 0);
      const later = new Date(today.getTime() + 5 * 86400000);

      const dropped = await seedTask('Undecided, no deadline');
      const promise = await seedTask(
        'Committed, due today',
        id => {
          a.actions.setItemsDeadline(id, today);
          a.actions.commit(id);
        },
        task => task.importance === 'committed'
      );
      const scheduled = await seedTask(
        'Important, due later',
        id => {
          a.actions.setItemsDeadline(id, later);
          a.actions.setImportance(id, 'important');
        },
        task => task.importance === 'important'
      );
      await settle();
      await watchUpdates();

      // Into Do (Important, Urgent): the undecided one needs a deadline (today) and becomes important; the
      // one that is already important only gets the deadline.
      const intoDo = planMatrixDrop(
        a.data.tasks.filter(t => t.id === dropped || t.id === scheduled),
        'do',
        new Date(),
        true,
        1
      );
      a.actions.setImportanceAndDeadline(dropChanges(intoDo, { deadline: today }));

      await waitFor(
        () => {
          const one = b.data.tasks.find(t => t.id === dropped);
          const two = b.data.tasks.find(t => t.id === scheduled);
          return (
            one?.importance === 'important' &&
            dayOf(one.deadline) === today.toDateString() &&
            dayOf(two?.deadline) === today.toDateString()
          );
        },
        { timeoutMs: 8000, message: 'B never saw the drop into Do' }
      );

      // Out of Urgent into Eliminate for the committed one: uncommit, removing its deadline.
      const intoEliminate = planMatrixDrop(
        a.data.tasks.filter(t => t.id === promise),
        'eliminate',
        new Date(),
        true,
        1
      );
      expect(intoEliminate.uncommitIds).toEqual([promise]);
      a.actions.setImportanceAndDeadline(
        dropChanges(intoEliminate, { deadline: null, removedIds: [promise] })
      );

      await waitFor(
        () => {
          const task = b.data.tasks.find(t => t.id === promise);
          return task?.importance === 'notImportant' && task.deadline === null;
        },
        { timeoutMs: 8000, message: 'B never saw the uncommitting drop' }
      );
      await settle();

      // One update event per record, and it carries importance and deadline together.
      expect(updatesFor(dropped)).toHaveLength(1);
      expect(updatesFor(dropped)[0].record.importance).toBe('important');
      expect(updatesFor(dropped)[0].record.deadline).toBeTruthy();
      expect(updatesFor(scheduled)).toHaveLength(1);
      expect(updatesFor(promise)).toHaveLength(1);
      expect(updatesFor(promise)[0].record.importance).toBe('notImportant');
      expect(updatesFor(promise)[0].record.deadline).toBe('');
    },
    TEST_TIMEOUT
  );

  it(
    'a drop into Unsorted sends importance back to undecided, on both engines',
    async () => {
      const id = await seedTask(
        'Important',
        taskId => a.actions.setImportance(taskId, 'important'),
        task => task.importance === 'important'
      );
      await settle();
      await watchUpdates();

      const plan = planMatrixDrop(
        a.data.tasks.filter(t => t.id === id),
        'unsorted',
        new Date(),
        true,
        1
      );
      a.actions.setImportanceAndDeadline(dropChanges(plan));

      await waitFor(() => b.data.tasks.find(t => t.id === id)?.importance === null, {
        timeoutMs: 8000,
        message: 'B never saw the item become undecided'
      });
      await settle();
      expect(updatesFor(id)).toHaveLength(1);
      expect(updatesFor(id)[0].record.importance).toBe('');
    },
    TEST_TIMEOUT
  );

  it(
    'commit and uncommit round trip: each action is one update, keeping or removing the deadline',
    async () => {
      const due = new Date();
      due.setHours(12, 0, 0, 0);
      due.setDate(due.getDate() + 3);

      const id = await seedTask('A promise', taskId => a.actions.setItemsDeadline(taskId, due));
      await waitFor(
        () => dayOf(b.data.tasks.find(t => t.id === id)?.deadline) === due.toDateString()
      );
      await settle();
      await watchUpdates();

      // Commit: one update, importance only (the deadline was already there).
      a.actions.commit(id);
      await waitFor(() => b.data.tasks.find(t => t.id === id)?.importance === 'committed', {
        timeoutMs: 8000,
        message: 'B never saw the commit'
      });
      await settle();
      expect(updatesFor(id)).toHaveLength(1);

      // Uncommit, keep the deadline: back to important on B, deadline intact.
      a.actions.uncommit(id, { removeDeadline: false });
      await waitFor(() => b.data.tasks.find(t => t.id === id)?.importance === 'important', {
        timeoutMs: 8000,
        message: 'B never saw the uncommit'
      });
      expect(dayOf(b.data.tasks.find(t => t.id === id)?.deadline)).toBe(due.toDateString());
      await settle();
      expect(updatesFor(id)).toHaveLength(2);

      // Commit again, then uncommit removing the deadline: one update carrying both fields.
      a.actions.commit(id);
      await waitFor(() => b.data.tasks.find(t => t.id === id)?.importance === 'committed');
      await settle();
      const before = updatesFor(id).length;
      a.actions.uncommit(id, { removeDeadline: true });
      await waitFor(
        () => {
          const task = b.data.tasks.find(t => t.id === id);
          return task?.importance === 'important' && task.deadline === null;
        },
        { timeoutMs: 8000, message: 'B never saw the uncommit with the deadline removed' }
      );
      await settle();
      expect(updatesFor(id)).toHaveLength(before + 1);
      const last = updatesFor(id)[before].record;
      expect(last.importance).toBe('important');
      expect(last.deadline).toBe('');
    },
    TEST_TIMEOUT
  );

  it(
    'commit with a picked deadline sends importance and deadline in one update',
    async () => {
      const picked = new Date();
      picked.setHours(12, 0, 0, 0);
      picked.setDate(picked.getDate() + 2);

      const id = await seedTask('No deadline yet');
      await settle();
      await watchUpdates();

      a.actions.commit(id, picked);
      await waitFor(
        () => {
          const task = b.data.tasks.find(t => t.id === id);
          return task?.importance === 'committed' && dayOf(task.deadline) === picked.toDateString();
        },
        { timeoutMs: 8000, message: 'B never saw the commit with a deadline' }
      );
      await settle();
      expect(updatesFor(id)).toHaveLength(1);
      expect(updatesFor(id)[0].record.importance).toBe('committed');
      expect(updatesFor(id)[0].record.deadline).toBeTruthy();
    },
    TEST_TIMEOUT
  );

  it(
    'a reorder inside a quadrant reaches B as one order update, leaving importance alone',
    async () => {
      const ids: string[] = [];
      for (const name of ['First', 'Second', 'Third']) {
        ids.push(
          await seedTask(
            name,
            taskId => a.actions.setImportance(taskId, 'important'),
            task => task.importance === 'important'
          )
        );
      }
      await settle();
      await watchUpdates();

      // Drag "Third" above "First" within the Schedule cell (the cell's own order is by `order`).
      const cell = [...a.data.tasks].sort((x, y) => (x.order < y.order ? -1 : 1)).map(t => t.id);
      const groups = new Map<string, unknown>(cell.map(id => [id, false]));
      const reordered = planReorder(cell, ids[2], ids[0], groups)!;
      a.actions.reorderItems(reordered);

      await waitFor(
        () => {
          const order = [...b.data.tasks]
            .sort((x, y) => (x.order < y.order ? -1 : 1))
            .map(t => t.id);
          return order.join() === reordered.join();
        },
        { timeoutMs: 8000, message: 'B never saw the new order' }
      );
      await settle();

      expect(updates).toHaveLength(1);
      expect(updates[0].id).toBe(ids[2]);
      expect(b.data.tasks.every(t => t.importance === 'important')).toBe(true);
    },
    TEST_TIMEOUT
  );
});
