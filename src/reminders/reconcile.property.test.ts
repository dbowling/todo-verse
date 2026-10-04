// Property-style tests for the reconciler (REMINDERS_SYNC.md §12): randomized edit sequences applied to a
// `FakeRemindersAdapter` and an in-memory `ThingsData`, with the run's output applied through the real
// `reducer`, checking after every step that
//   - convergence/idempotence: reconciling again with no external change produces zero writes (R16);
//   - safety: no link is shared, nothing in Toverse is hard-deleted by the bridge, repeating reminders are
//     never touched;
//   - agreement: with outbound on, every linked, live pair holds the same name, notes, completion, schedule
//     and list once a run has finished.
// The generator is a seeded PRNG, so a failure names the seed and step and reproduces exactly.

import { describe, expect, it } from 'vitest';
import { keyAfterLast } from '../models/order';
import type { ThingsData } from '../models/types';
import {
  dueFromTask,
  localDateString,
  normalizeName,
  normalizeNotes,
  sameSchedule
} from './mapping';
import {
  Harness,
  NOW,
  isQuiet,
  makeList,
  makeProject,
  makeReminder,
  makeTask
} from './testHarness';
import type { Pairing, ReminderRecord } from './types';

const L_INBOX = 'list-inbox';
const L_A = 'list-a';
const L_B = 'list-b';
const L_X = 'list-x';
const LISTS = [L_INBOX, L_A, L_B, L_X];
const PROJECTS = ['proj-a', 'proj-b', 'proj-c'];
const NAMES = ['Alpha', 'alpha ', 'Beta', 'Gamma', 'Delta', '', 'Épsilon'];

const pairings: Pairing[] = [
  { listId: L_INBOX, listTitle: 'Reminders', target: { kind: 'inbox' } },
  { listId: L_A, listTitle: 'Home', target: { kind: 'project', projectId: 'proj-a' } },
  { listId: L_B, listTitle: 'Work', target: { kind: 'project', projectId: 'proj-b' } }
];
const LIST_OF_PROJECT: Record<string, string | undefined> = { 'proj-a': L_A, 'proj-b': L_B };

class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  /** mulberry32 */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)];
  }
}

function dayOffset(h: Harness, offset: number): Date {
  return new Date(h.now.getFullYear(), h.now.getMonth(), h.now.getDate() + offset);
}

function randomDue(rng: Rng, h: Harness): ReminderRecord['due'] {
  if (rng.chance(0.3)) return null;
  const date = localDateString(dayOffset(h, rng.int(12) - 4));
  return rng.chance(0.3) ? { date, time: rng.pick(['08:00', '09:30', '18:00']) } : { date };
}

let counter = 0;

function addRandomReminder(h: Harness, rng: Rng): void {
  const completed = rng.chance(0.2);
  h.adapter.simulateExternalChange(draft => {
    draft.reminders.push(
      makeReminder({
        id: `r-${(counter += 1)}`,
        externalId: `ext-r-${counter}`,
        listId: rng.pick(LISTS),
        title: rng.pick(NAMES),
        notes: rng.chance(0.3) ? rng.pick(['a', 'b']) : null,
        due: randomDue(rng, h),
        completed,
        completionDate: completed ? h.now.toISOString() : null
      })
    );
  });
}

function randomTaskId(h: Harness, rng: Rng): string | null {
  return h.data.tasks.length === 0 ? null : rng.pick(h.data.tasks).id;
}

function randomReminderId(h: Harness, rng: Rng): string | null {
  const all = h.adapter.all();
  return all.length === 0 ? null : rng.pick(all).id;
}

type Edit = { name: string; apply: (h: Harness, rng: Rng) => void };

const EDITS: Edit[] = [
  // --- Toverse side ---
  {
    name: 'toverse: rename',
    apply: (h, rng) => {
      const id = randomTaskId(h, rng);
      if (id) h.dispatch({ type: 'SET_ITEM_NAME', id, name: rng.pick(NAMES) });
    }
  },
  {
    name: 'toverse: notes',
    apply: (h, rng) => {
      const id = randomTaskId(h, rng);
      if (id)
        h.dispatch({ type: 'SET_ITEM_NOTES', id, notes: rng.pick(['', 'a', 'b', 'long notes']) });
    }
  },
  {
    name: 'toverse: status',
    apply: (h, rng) => {
      const id = randomTaskId(h, rng);
      if (id) {
        h.dispatch({
          type: 'MARK_ITEMS_AS',
          ids: [id],
          status: rng.pick(['new', 'completed', 'canceled'] as const)
        });
      }
    }
  },
  {
    name: 'toverse: schedule',
    apply: (h, rng) => {
      const id = randomTaskId(h, rng);
      if (!id) return;
      const when = rng.pick(['today', 'upcoming', 'anytime', 'someday'] as const);
      h.dispatch({
        type: 'SET_ITEMS_WHEN',
        ids: [id],
        when,
        date: when === 'upcoming' ? dayOffset(h, rng.int(10) - 2) : null
      });
    }
  },
  {
    name: 'toverse: deadline',
    apply: (h, rng) => {
      const id = randomTaskId(h, rng);
      if (id) {
        h.dispatch({
          type: 'SET_ITEMS_DEADLINE',
          ids: [id],
          deadline: rng.chance(0.4) ? null : dayOffset(h, rng.int(20))
        });
      }
    }
  },
  {
    name: 'toverse: move',
    apply: (h, rng) => {
      const id = randomTaskId(h, rng);
      if (!id) return;
      if (rng.chance(0.25)) h.dispatch({ type: 'MOVE_TASKS_TO_INBOX', ids: [id] });
      else h.dispatch({ type: 'MOVE_TASKS_TO_PROJECT', ids: [id], projectId: rng.pick(PROJECTS) });
    }
  },
  {
    name: 'toverse: trash',
    apply: (h, rng) => {
      const id = randomTaskId(h, rng);
      if (id) h.dispatch({ type: 'DELETE_ITEMS', ids: [id] });
    }
  },
  {
    name: 'toverse: restore',
    apply: (h, rng) => {
      const trashed = h.data.tasks.filter(task => task.isDeleted);
      if (trashed.length > 0) h.dispatch({ type: 'UNDELETE_ITEMS', ids: [rng.pick(trashed).id] });
    }
  },
  {
    name: 'toverse: empty trash',
    apply: h => {
      h.dispatch({ type: 'DESTROY_DELETED_ITEMS' });
    }
  },
  {
    name: 'toverse: create',
    apply: (h, rng) => {
      const id = `t-${(counter += 1)}`;
      const place = rng.int(4);
      h.dispatch(
        {
          type: 'CREATE_TASK',
          id,
          order: keyAfterLast(h.data.tasks),
          isInbox: place === 0,
          when: rng.pick(['anytime', 'today'] as const),
          projectId: place === 0 ? null : PROJECTS[place - 1]
        },
        { type: 'SET_ITEM_NAME', id, name: rng.pick(NAMES) }
      );
    }
  },
  {
    name: 'settings: outbound',
    apply: (h, rng) => {
      h.settings = { ...h.settings, outbound: rng.chance(0.7) };
    }
  },
  {
    name: 'settings: delete behavior',
    apply: (h, rng) => {
      h.settings = { ...h.settings, deleteBehavior: rng.pick(['remove', 'complete'] as const) };
    }
  },
  {
    name: 'time: next day',
    apply: h => {
      h.now = new Date(h.now.getFullYear(), h.now.getMonth(), h.now.getDate() + 1, 10, 0, 0);
    }
  },
  // --- Reminders side ---
  {
    name: 'reminders: rename',
    apply: (h, rng) => {
      const id = randomReminderId(h, rng);
      if (id) {
        h.adapter.simulateExternalChange(draft => {
          draft.reminders.find(reminder => reminder.id === id)!.title = rng.pick(NAMES);
        });
      }
    }
  },
  {
    name: 'reminders: notes',
    apply: (h, rng) => {
      const id = randomReminderId(h, rng);
      if (id) {
        h.adapter.simulateExternalChange(draft => {
          draft.reminders.find(reminder => reminder.id === id)!.notes = rng.pick([
            null,
            '',
            'a',
            'b'
          ]);
        });
      }
    }
  },
  {
    name: 'reminders: completion',
    apply: (h, rng) => {
      const id = randomReminderId(h, rng);
      if (id) {
        h.adapter.simulateExternalChange(draft => {
          const reminder = draft.reminders.find(candidate => candidate.id === id)!;
          reminder.completed = !reminder.completed;
          reminder.completionDate = reminder.completed ? h.now.toISOString() : null;
        });
      }
    }
  },
  {
    name: 'reminders: due',
    apply: (h, rng) => {
      const id = randomReminderId(h, rng);
      if (id) {
        const due = randomDue(rng, h);
        h.adapter.simulateExternalChange(draft => {
          draft.reminders.find(reminder => reminder.id === id)!.due = due;
        });
      }
    }
  },
  {
    name: 'reminders: move list',
    apply: (h, rng) => {
      const id = randomReminderId(h, rng);
      if (id) {
        const listId = rng.pick(LISTS);
        h.adapter.simulateExternalChange(draft => {
          draft.reminders.find(reminder => reminder.id === id)!.listId = listId;
        });
      }
    }
  },
  {
    name: 'reminders: delete',
    apply: (h, rng) => {
      const id = randomReminderId(h, rng);
      if (id) {
        h.adapter.simulateExternalChange(draft => {
          draft.reminders.splice(
            draft.reminders.findIndex(reminder => reminder.id === id),
            1
          );
        });
      }
    }
  },
  {
    name: 'reminders: create',
    apply: (h, rng) => addRandomReminder(h, rng)
  },
  {
    name: 'reminders: make repeating',
    apply: (h, rng) => {
      const id = randomReminderId(h, rng);
      if (id) {
        h.adapter.simulateExternalChange(draft => {
          draft.reminders.find(reminder => reminder.id === id)!.hasRecurrence = true;
        });
      }
    }
  },
  {
    name: 'reminders: user alarm',
    apply: (h, rng) => {
      const id = randomReminderId(h, rng);
      if (id) {
        h.adapter.simulateExternalChange(draft => {
          draft.alarms[id] = [{ date: localDateString(dayOffset(h, rng.int(30))), time: '07:00' }];
        });
      }
    }
  }
];

function initialState(rng: Rng): Harness {
  const tasks = Array.from({ length: rng.int(5) }, (_, index) => {
    const place = rng.int(5);
    const when = rng.pick(['today', 'upcoming', 'anytime', 'someday'] as const);
    const done = rng.chance(0.15);
    return makeTask({
      id: `t-init-${index}`,
      name: rng.pick(NAMES),
      notes: rng.chance(0.3) ? 'n' : '',
      isInbox: place === 0,
      projectId: place >= 1 && place <= 3 ? PROJECTS[place - 1] : null,
      when,
      upcomingAt:
        when === 'upcoming'
          ? new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + rng.int(8))
          : null,
      status: done ? 'completed' : 'new',
      processedAt: done ? NOW : null,
      deadline: rng.chance(0.2)
        ? new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 6)
        : null
    });
  });
  const reminders = Array.from({ length: rng.int(5) }, (_, index) => {
    const done = rng.chance(0.15);
    return makeReminder({
      id: `r-init-${index}`,
      listId: rng.pick(LISTS),
      title: rng.pick(NAMES),
      notes: rng.chance(0.3) ? 'n' : null,
      due: rng.chance(0.5)
        ? {
            date: localDateString(
              new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + rng.int(8) - 2)
            )
          }
        : null,
      completed: done,
      completionDate: done ? NOW.toISOString() : null
    });
  });
  const data: ThingsData = {
    tasks,
    projects: PROJECTS.map(id => makeProject({ id })),
    tags: []
  };
  return new Harness({
    data,
    lists: LISTS.map(id => makeList({ id, isDefault: id === L_INBOX })),
    reminders,
    settings: {
      enabled: true,
      outbound: rng.chance(0.6),
      deleteBehavior: rng.pick(['remove', 'complete'] as const),
      pairings
    }
  });
}

function recurringState(h: Harness): string {
  return JSON.stringify(
    h.adapter
      .all()
      .filter(reminder => reminder.hasRecurrence)
      .map(reminder => ({ ...reminder, lastModified: null }))
  );
}

function expectedListOf(task: { isInbox: boolean; projectId: string | null }): string | null {
  if (task.isInbox) return L_INBOX;
  if (task.projectId) return LIST_OF_PROJECT[task.projectId] ?? null;
  return null;
}

function checkAgreement(h: Harness, context: string): void {
  for (const link of h.links) {
    if (link.retired) continue;
    const task = h.data.tasks.find(candidate => candidate.id === link.taskId);
    const reminder = h.adapter.getReminder(link.reminderId);
    if (!task || task.isDeleted || !reminder || reminder.hasRecurrence) continue;
    const here = `${context} task ${task.id} reminder ${reminder.id}`;
    expect(normalizeName(task.name), `${here}: name`).toBe(normalizeName(reminder.title));
    expect(task.notes, `${here}: notes`).toBe(normalizeNotes(reminder.notes));
    expect(task.status !== 'new', `${here}: completed`).toBe(reminder.completed);
    expect(
      sameSchedule(dueFromTask(task, h.now), reminder.due, h.now),
      `${here}: schedule ${JSON.stringify([task.when, task.upcomingAt, reminder.due])}`
    ).toBe(true);
    const expectedList = expectedListOf(task);
    if (expectedList !== null) {
      expect(reminder.listId, `${here}: list`).toBe(expectedList);
    }
  }
}

function checkLinks(h: Harness, context: string): void {
  const active = h.links.filter(link => !link.retired);
  expect(
    new Set(active.map(link => link.taskId)).size,
    `${context}: one active link per task`
  ).toBe(active.length);
  expect(
    new Set(active.map(link => link.reminderId)).size,
    `${context}: one active link per reminder`
  ).toBe(active.length);
  for (const link of active) {
    // A completed to-do keeps its link when its reminder disappears: that is indistinguishable from the
    // reminder aging out of the completed window (reconcile.ts, §8.4 decision).
    const task = h.data.tasks.find(candidate => candidate.id === link.taskId);
    if (!task || task.status === 'new') {
      expect(
        h.adapter.getReminder(link.reminderId),
        `${context}: reminder of ${link.taskId} exists`
      ).toBeDefined();
    }
    if (h.settings.outbound && !h.adapter.getReminder(link.reminderId)?.hasRecurrence) {
      expect(
        h.data.tasks.some(task => task.id === link.taskId),
        `${context}: task of ${link.reminderId} exists`
      ).toBe(true);
    }
  }
  for (const taskId of Object.keys(h.shadow)) {
    expect(
      h.links.some(link => link.taskId === taskId),
      `${context}: shadow entry ${taskId} has a link`
    ).toBe(true);
  }
}

const SEQUENCES = Number(process.env.REMINDERS_PROPERTY_SEQUENCES ?? 220);
const STEPS = 9;

const seen = new Map<string, number>();
function tally(key: string): void {
  seen.set(key, (seen.get(key) ?? 0) + 1);
}

describe('convergence, idempotence and safety over randomized edit sequences (R16)', () => {
  it(`holds over ${SEQUENCES} sequences of ${STEPS} steps`, async () => {
    for (let seed = 1; seed <= SEQUENCES; seed += 1) {
      const rng = new Rng(seed * 7919);
      const h = initialState(rng);
      const history: string[] = [];

      // The first run: links twins, imports, exports.
      await h.run();
      for (let step = 1; step <= STEPS; step += 1) {
        const edits = Array.from({ length: 1 + rng.int(3) }, () => rng.pick(EDITS));
        for (const edit of edits) {
          history.push(`${step}: ${edit.name}`);
          edit.apply(h, rng);
        }
        const context = `seed ${seed} step ${step} [${history.slice(-6).join(' | ')}]`;

        const tasksBefore = new Set(h.data.tasks.map(task => task.id));
        const repeatingBefore = recurringState(h);
        const first = await h.run();
        for (const op of first.storeOps) tally(`store:${op.type}`);
        for (const upsert of first.upserts)
          tally(upsert.id === undefined ? 'upsert:create' : 'upsert:update');
        if (first.removals.length > 0) tally('removal');
        for (const entry of first.log) tally(`log:${entry.kind}`);

        // Safety.
        for (const id of tasksBefore) {
          expect(
            h.data.tasks.some(task => task.id === id),
            `${context}: the bridge never hard-deletes (${id})`
          ).toBe(true);
        }
        expect(recurringState(h), `${context}: repeating reminders are untouched`).toBe(
          repeatingBefore
        );
        checkLinks(h, context);

        // Convergence and idempotence: nothing left to do, and the stored state is a fixed point.
        const second = await h.compute();
        expect(
          isQuiet(second),
          `${context}: second run not quiet\nfirst: ${JSON.stringify(first.log)}\nsecond: ${JSON.stringify(second, null, 1)}`
        ).toBe(true);
        expect(second.nextShadow, `${context}: shadow is a fixed point`).toEqual(h.shadow);
        // (A retired link whose reminder is gone is garbage-collected one run later; that is bookkeeping, not
        // a write, so only the live links must be a fixed point.)
        expect(
          second.nextLinks.filter(link => !link.retired),
          `${context}: live links are a fixed point`
        ).toEqual(h.links.filter(link => !link.retired));

        // Agreement of what Toverse and Reminders hold, once sending is allowed.
        if (h.settings.outbound) checkAgreement(h, context);
      }
    }

    // The generator reaches every kind of change (so the test is not vacuously quiet).
    for (const key of [
      'store:createTask',
      'store:updateTask',
      'store:markItemsAs',
      'store:setItemsWhen',
      'store:moveTasksToProject',
      'store:moveTasksToInbox',
      'store:deleteItems',
      'upsert:create',
      'upsert:update',
      'removal',
      'log:conflict',
      'log:unlink',
      'log:import',
      'log:export'
    ]) {
      expect(seen.get(key) ?? 0, `the generator never produced ${key}`).toBeGreaterThan(0);
    }
  });
});
