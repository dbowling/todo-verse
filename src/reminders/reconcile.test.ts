import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../models/types';
import { localDateString } from './mapping';
import type { ReconcileOutput } from './reconcile';
import {
  Harness,
  NOW,
  isQuiet,
  makeList,
  makeProject,
  makeReminder,
  makeTask
} from './testHarness';
import type { BridgeSettings, Pairing, ReminderRecord } from './types';

afterEach(() => {
  vi.unstubAllEnvs();
});

const L_INBOX = 'list-inbox';
const L_A = 'list-a';
const L_B = 'list-b';
const L_X = 'list-x';

const lists = [
  makeList({ id: L_INBOX, title: 'Reminders', isDefault: true }),
  makeList({ id: L_A, title: 'Home' }),
  makeList({ id: L_B, title: 'Work' }),
  makeList({ id: L_X, title: 'Shopping' })
];
const projects = [
  makeProject({ id: 'proj-a', name: 'Home' }),
  makeProject({ id: 'proj-b', name: 'Work' }),
  makeProject({ id: 'proj-c', name: 'Unsynced' })
];
const pairings: Pairing[] = [
  { listId: L_INBOX, listTitle: 'Reminders', target: { kind: 'inbox' } },
  { listId: L_A, listTitle: 'Home', target: { kind: 'project', projectId: 'proj-a' } },
  { listId: L_B, listTitle: 'Work', target: { kind: 'project', projectId: 'proj-b' } }
];

function make(
  options: {
    tasks?: Task[];
    reminders?: ReminderRecord[];
    outbound?: boolean;
    settings?: Partial<BridgeSettings>;
  } = {}
): Harness {
  return new Harness({
    data: { tasks: options.tasks ?? [], projects: structuredClone(projects), tags: [] },
    lists,
    reminders: options.reminders ?? [],
    settings: {
      enabled: true,
      outbound: options.outbound ?? true,
      pairings,
      ...options.settings
    }
  });
}

/** One task in project A and its twin reminder in list A, linked by a first run. */
async function pair(
  options: {
    task?: Partial<Task>;
    reminder?: Partial<ReminderRecord>;
    outbound?: boolean;
    settings?: Partial<BridgeSettings>;
  } = {}
): Promise<Harness> {
  const h = make({
    tasks: [makeTask({ id: 't1', name: 'Pay rent', projectId: 'proj-a', ...options.task })],
    reminders: [makeReminder({ id: 'r1', title: 'Pay rent', listId: L_A, ...options.reminder })],
    outbound: options.outbound,
    settings: options.settings
  });
  await h.run();
  expect(h.link('t1')?.reminderId).toBe('r1');
  return h;
}

function editReminder(h: Harness, fn: (reminder: ReminderRecord) => void, id = 'r1'): void {
  h.adapter.simulateExternalChange(draft => {
    fn(draft.reminders.find(reminder => reminder.id === id)!);
  });
}

function day(offset: number): string {
  return localDateString(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + offset));
}

function dayDate(offset: number): Date {
  return new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + offset);
}

function logOf(output: ReconcileOutput, kind: string): string[] {
  return output.log.filter(entry => entry.kind === kind).map(entry => entry.message);
}

describe('creates, Reminders → Toverse (§8.2)', () => {
  it('an unlinked reminder in the Inbox list becomes an Inbox task', async () => {
    const h = make({
      reminders: [
        makeReminder({
          id: 'r1',
          title: 'Call dentist',
          notes: 'ask about Friday',
          listId: L_INBOX,
          created: '2026-08-15T07:30:00.000Z'
        })
      ]
    });
    const out = await h.compute();
    expect(out.storeOps).toHaveLength(1);
    const op = out.storeOps[0];
    if (op.type !== 'createTask') throw new Error('expected createTask');
    expect(op.task).toMatchObject({
      kind: 'task',
      name: 'Call dentist',
      notes: 'ask about Friday',
      isInbox: true,
      projectId: null,
      when: 'anytime',
      status: 'new',
      isDeleted: false
    });
    expect(op.task.createdAt.toISOString()).toBe('2026-08-15T07:30:00.000Z');
    expect(op.task.id).toMatch(/^[a-z0-9]{15}$/);
    expect(out.nextLinks).toEqual([
      {
        taskId: op.task.id,
        reminderId: 'r1',
        externalId: 'ext-r1',
        listId: L_INBOX,
        retired: false
      }
    ]);
    expect(out.nextShadow[op.task.id]).toMatchObject({ name: 'Call dentist', listId: L_INBOX });
    expect(out.upserts).toEqual([]);
    expect(out.preview.toToverse).toEqual([{ title: 'Call dentist', target: { kind: 'inbox' } }]);
  });

  it('an unlinked reminder in a project list becomes a task of that project', async () => {
    const h = make({ reminders: [makeReminder({ id: 'r1', title: 'Pay rent', listId: L_A })] });
    const out = await h.compute();
    const op = out.storeOps[0];
    if (op.type !== 'createTask') throw new Error('expected createTask');
    expect(op.task).toMatchObject({ isInbox: false, projectId: 'proj-a' });
  });

  it('takes `when` from the due date: today, overdue, upcoming and none', async () => {
    const h = make({
      reminders: [
        makeReminder({ id: 'r-today', title: 'today', listId: L_A, due: { date: day(0) } }),
        makeReminder({ id: 'r-late', title: 'late', listId: L_A, due: { date: day(-3) } }),
        makeReminder({
          id: 'r-soon',
          title: 'soon',
          listId: L_A,
          due: { date: day(5), time: '08:00' }
        }),
        makeReminder({ id: 'r-none', title: 'none', listId: L_A })
      ]
    });
    const out = await h.compute();
    const tasks = out.storeOps.flatMap(op => (op.type === 'createTask' ? [op.task] : []));
    const byName = Object.fromEntries(tasks.map(task => [task.name, task]));
    expect(byName.today).toMatchObject({ when: 'today', upcomingAt: null });
    expect(byName.late).toMatchObject({ when: 'today', upcomingAt: null });
    expect(byName.soon.when).toBe('upcoming');
    expect(localDateString(byName.soon.upcomingAt!)).toBe(day(5));
    expect(byName.none).toMatchObject({ when: 'anytime', upcomingAt: null });
  });

  it('imports a completed reminder as a completed task, processed when it was completed', async () => {
    const h = make({
      reminders: [
        makeReminder({
          id: 'r1',
          title: 'Done thing',
          listId: L_A,
          completed: true,
          completionDate: new Date(NOW.getTime() - 3 * 86_400_000).toISOString()
        })
      ]
    });
    const out = await h.compute();
    const op = out.storeOps[0];
    if (op.type !== 'createTask') throw new Error('expected createTask');
    expect(op.task.status).toBe('completed');
    expect(op.task.processedAt?.toISOString()).toBe(
      new Date(NOW.getTime() - 3 * 86_400_000).toISOString()
    );
    expect(out.nextShadow[op.task.id].completed).toBe(true);
  });

  it('gives every new task a key after all existing ones, in increasing order', async () => {
    const h = make({
      tasks: [makeTask({ id: 'existing', order: 'a5', projectId: 'proj-c' })],
      reminders: [
        makeReminder({ id: 'r1', title: 'one', listId: L_A }),
        makeReminder({ id: 'r2', title: 'two', listId: L_A }),
        makeReminder({ id: 'r3', title: 'three', listId: L_INBOX })
      ]
    });
    const out = await h.compute();
    const orders = out.storeOps.flatMap(op => (op.type === 'createTask' ? [op.task.order] : []));
    expect(orders).toHaveLength(3);
    expect(orders[0] > 'a5').toBe(true);
    expect(orders[1] > orders[0]).toBe(true);
    expect(orders[2] > orders[1]).toBe(true);
  });

  it('keeps an untitled reminder untitled in Toverse but equal in the shadow', async () => {
    const h = make({ reminders: [makeReminder({ id: 'r1', title: '', listId: L_A })] });
    await h.run();
    expect(h.data.tasks[0].name).toBe('');
    expect(isQuiet(await h.compute())).toBe(true);
  });
});

describe('creates, Toverse → Reminders (§8.2)', () => {
  it('an unlinked task in a paired project becomes a reminder when outbound is on', async () => {
    const h = make({
      tasks: [
        makeTask({
          id: 't1',
          name: 'Pay rent',
          notes: 'by the 1st',
          projectId: 'proj-a',
          when: 'upcoming',
          upcomingAt: dayDate(4)
        })
      ]
    });
    const out = await h.compute();
    expect(out.upserts).toEqual([
      {
        taskId: 't1',
        listId: L_A,
        title: 'Pay rent',
        notes: 'by the 1st',
        completed: false,
        due: { date: day(4) }
      }
    ]);
    expect(out.upserts[0].id).toBeUndefined();
    expect(out.nextLinks).toEqual([]); // the bridge adds the link from save()'s result
    expect(out.nextShadow.t1).toMatchObject({
      name: 'Pay rent',
      listId: L_A,
      due: { date: day(4) }
    });
    expect(out.preview.toReminders).toEqual([{ name: 'Pay rent', listId: L_A }]);
  });

  it('an Inbox task goes to the Inbox list, with no due date unless scheduled', async () => {
    const h = make({ tasks: [makeTask({ id: 't1', name: 'Idea', isInbox: true })] });
    const out = await h.compute();
    expect(out.upserts).toMatchObject([{ taskId: 't1', listId: L_INBOX, due: null, notes: null }]);
  });

  it('writes a blank name as "New Reminder"', async () => {
    const h = make({ tasks: [makeTask({ id: 't1', name: '', projectId: 'proj-a' })] });
    const out = await h.compute();
    expect(out.upserts[0].title).toBe('New Reminder');
  });

  it('does nothing, not even a shadow entry, when outbound is off', async () => {
    const h = make({
      tasks: [makeTask({ id: 't1', name: 'Pay rent', projectId: 'proj-a' })],
      outbound: false
    });
    const out = await h.compute();
    expect(out.upserts).toEqual([]);
    expect(out.nextShadow).toEqual({});
    expect(out.preview.toReminders).toEqual([]);
    expect(isQuiet(out)).toBe(true);
  });

  it('leaves out of scope, finished and trashed tasks alone', async () => {
    const h = make({
      tasks: [
        makeTask({ id: 'unpaired', projectId: 'proj-c' }),
        makeTask({ id: 'loose' }),
        makeTask({ id: 'done', projectId: 'proj-a', status: 'completed' }),
        makeTask({ id: 'cancelled', projectId: 'proj-a', status: 'canceled' }),
        makeTask({ id: 'trashed', projectId: 'proj-a', isDeleted: true })
      ]
    });
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('a fresh run then the bridge-built link leaves nothing to do', async () => {
    const h = make({ tasks: [makeTask({ id: 't1', name: 'Pay rent', projectId: 'proj-a' })] });
    await h.run();
    expect(h.adapter.all()).toHaveLength(1);
    expect(h.link('t1')).toBeDefined();
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('creates nothing when the fetch failed (it cannot tell what already exists)', async () => {
    const h = make({ tasks: [makeTask({ id: 't1', name: 'Pay rent', projectId: 'proj-a' })] });
    h.fetchSucceeded = false;
    expect((await h.compute()).upserts).toEqual([]);
  });
});

describe('scope', () => {
  it('ignores reminders in unpaired lists and reports the lists it saw', async () => {
    const h = make({
      reminders: [
        makeReminder({ id: 'r1', title: 'milk', listId: L_X }),
        makeReminder({ id: 'r2', title: 'eggs', listId: L_X })
      ]
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.preview.unpairedListsSeen).toEqual([L_X]);
  });

  it('skips repeating reminders and counts the ones in paired lists', async () => {
    const h = make({
      reminders: [
        makeReminder({ id: 'r1', title: 'water plants', listId: L_A, hasRecurrence: true }),
        makeReminder({ id: 'r2', title: 'pay rent', listId: L_INBOX, hasRecurrence: true }),
        makeReminder({ id: 'r3', title: 'repeating elsewhere', listId: L_X, hasRecurrence: true })
      ]
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.preview.repeatingSkipped).toBe(2);
  });

  it('leaves a linked reminder alone when it turns into a repeating one (and does not read it as deleted)', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.hasRecurrence = true;
      reminder.title = 'renamed while repeating';
    });
    h.dispatch({ type: 'SET_ITEM_NAME', id: 't1', name: 'also renamed in Toverse' });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.upserts).toEqual([]);
    expect(out.removals).toEqual([]);
    expect(out.nextLinks[0].retired).toBe(false);
  });

  it('a hasRecurrence link survives a run with the repeating reminder still present, then a deletion is seen', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.hasRecurrence = true;
    });
    await h.run();
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, draft.reminders.length);
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([{ type: 'deleteItems', ids: ['t1'] }]);
  });

  it('skips a pairing whose Reminders list vanished, once, and deletes nothing', async () => {
    const h = await pair();
    h.adapter.simulateExternalChange(draft => {
      draft.lists.splice(
        draft.lists.findIndex(list => list.id === L_A),
        1
      );
      draft.reminders.splice(0, draft.reminders.length);
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.upserts).toEqual([]);
    expect(out.nextLinks).toEqual(h.links);
    expect(out.nextShadow).toEqual(h.shadow);
    expect(logOf(out, 'error')).toHaveLength(1);
    expect(logOf(out, 'error')[0]).toContain('Home');
  });

  it('skips a pairing whose Toverse project was deleted', async () => {
    const h = make({
      reminders: [makeReminder({ id: 'r1', title: 'x', listId: L_A })],
      tasks: []
    });
    h.data = { ...h.data, projects: h.data.projects.filter(project => project.id !== 'proj-a') };
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(logOf(out, 'error')).toHaveLength(1);
  });
});

describe('first-sync twin matching (§8.2)', () => {
  it('links an unlinked reminder and task with the same trimmed, case-insensitive name', async () => {
    const h = make({
      tasks: [makeTask({ id: 't1', name: '  Renew Passport ', projectId: 'proj-a' })],
      reminders: [makeReminder({ id: 'r1', title: 'renew passport', listId: L_A })]
    });
    const out = await h.compute();
    expect(out.preview.linkedTwins).toEqual([{ name: '  Renew Passport ' }]);
    expect(out.preview.toToverse).toEqual([]);
    expect(out.preview.toReminders).toEqual([]);
    expect(out.storeOps.filter(op => op.type === 'createTask')).toEqual([]);
    expect(out.nextLinks).toEqual([
      { taskId: 't1', reminderId: 'r1', externalId: 'ext-r1', listId: L_A, retired: false }
    ]);
    expect(out.nextShadow.t1).toBeDefined();
  });

  it('does not match across pairings', async () => {
    const h = make({
      tasks: [makeTask({ id: 't1', name: 'Buy filters', projectId: 'proj-a' })],
      reminders: [makeReminder({ id: 'r1', title: 'Buy filters', listId: L_B })]
    });
    const out = await h.compute();
    expect(out.preview.linkedTwins).toEqual([]);
    expect(out.preview.toToverse).toHaveLength(1);
    expect(out.preview.toReminders).toHaveLength(1);
  });

  it('does not match when the due dates disagree', async () => {
    const h = make({
      tasks: [
        makeTask({
          id: 't1',
          name: 'Buy filters',
          projectId: 'proj-a',
          when: 'upcoming',
          upcomingAt: dayDate(3)
        })
      ],
      reminders: [
        makeReminder({ id: 'r1', title: 'Buy filters', listId: L_A, due: { date: day(9) } })
      ]
    });
    const out = await h.compute();
    expect(out.preview.linkedTwins).toEqual([]);
    expect(out.preview.toToverse).toHaveLength(1);
  });

  it('matches when only one side has a date, and when both are "today" in Toverse terms', async () => {
    const h = make({
      tasks: [
        makeTask({
          id: 't1',
          name: 'One',
          projectId: 'proj-a',
          when: 'upcoming',
          upcomingAt: dayDate(3)
        }),
        makeTask({ id: 't2', name: 'Two', projectId: 'proj-a', when: 'today' })
      ],
      reminders: [
        makeReminder({ id: 'r1', title: 'One', listId: L_A }),
        makeReminder({ id: 'r2', title: 'Two', listId: L_A, due: { date: day(-2) } })
      ]
    });
    const out = await h.compute();
    expect(out.preview.linkedTwins.map(twin => twin.name).sort()).toEqual(['One', 'Two']);
  });

  it('pairs duplicates one to one', async () => {
    const h = make({
      tasks: [
        makeTask({ id: 't1', name: 'Same', projectId: 'proj-a' }),
        makeTask({ id: 't2', name: 'Same', projectId: 'proj-a' })
      ],
      reminders: [makeReminder({ id: 'r1', title: 'Same', listId: L_A })]
    });
    const out = await h.compute();
    expect(out.preview.linkedTwins).toHaveLength(1);
    expect(out.preview.toReminders).toHaveLength(1); // the second task gets its own reminder
    expect(out.nextLinks).toHaveLength(1);
  });

  it('merges the twins: Toverse wins a title clash, notes and dates are not blanked, completed wins', async () => {
    const h = make({
      tasks: [
        makeTask({
          id: 't1',
          name: 'Taxes',
          notes: '',
          projectId: 'proj-a',
          when: 'upcoming',
          upcomingAt: dayDate(7)
        }),
        makeTask({ id: 't2', name: 'Filters', notes: 'size 20x20', projectId: 'proj-a' })
      ],
      reminders: [
        makeReminder({ id: 'r1', title: 'taxes', notes: 'bring W2', listId: L_A }),
        makeReminder({
          id: 'r2',
          title: 'filters',
          notes: null,
          listId: L_A,
          completed: true,
          completionDate: NOW.toISOString()
        })
      ]
    });
    await h.run();
    // t1: notes came from the reminder (Toverse's were empty), the date was kept (the reminder had none)
    expect(h.task('t1').notes).toBe('bring W2');
    expect(h.adapter.getReminder('r1')!.due).toEqual({ date: day(7) });
    // title clash: Toverse's spelling wins
    expect(h.adapter.getReminder('r1')!.title).toBe('Taxes');
    // t2: completion won, notes pushed
    expect(h.task('t2').status).toBe('completed');
    expect(h.adapter.getReminder('r2')!.notes).toBe('size 20x20');
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('with outbound off, twins are still linked, and Toverse values stay unsent', async () => {
    const h = make({
      tasks: [makeTask({ id: 't1', name: 'Taxes', projectId: 'proj-a' })],
      reminders: [makeReminder({ id: 'r1', title: 'taxes', listId: L_A })],
      outbound: false
    });
    const out = await h.run();
    expect(out.preview.linkedTwins).toHaveLength(1);
    expect(out.upserts).toEqual([]);
    expect(h.adapter.getReminder('r1')!.title).toBe('taxes');
    expect(h.task('t1').name).toBe('Taxes');
    expect(isQuiet(await h.compute())).toBe(true);
  });
});

describe('three-way merge, name (§8.3)', () => {
  it('nothing changed → nothing', async () => {
    const h = await pair();
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('Toverse only → written to Reminders, shadow updated', async () => {
    const h = await pair();
    h.dispatch({ type: 'SET_ITEM_NAME', id: 't1', name: 'Pay rent today' });
    const out = await h.compute();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, title: 'Pay rent today' }]);
    expect(out.storeOps).toEqual([]);
    expect(out.nextShadow.t1.name).toBe('Pay rent today');
  });

  it('Toverse only, outbound off → not sent, not recorded, and not reverted by the next run', async () => {
    const h = await pair({ outbound: false });
    h.dispatch({ type: 'SET_ITEM_NAME', id: 't1', name: 'Pay rent today' });
    const out = await h.run();
    expect(out.upserts).toEqual([]);
    expect(out.nextShadow.t1.name).toBe('Pay rent');
    expect(h.task('t1').name).toBe('Pay rent today');
    expect(isQuiet(await h.compute())).toBe(true);
    // Turning sending on delivers the pending edit.
    h.settings = { ...h.settings, outbound: true };
    await h.run();
    expect(h.adapter.getReminder('r1')!.title).toBe('Pay rent today');
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('Reminders only → written to Toverse', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.title = 'Pay rent (late)';
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([
      { type: 'updateTask', id: 't1', patch: { name: 'Pay rent (late)' } }
    ]);
    expect(out.upserts).toEqual([]);
    expect(out.nextShadow.t1.name).toBe('Pay rent (late)');
    expect(logOf(out, 'import')[0]).toContain('Pay rent (late)');
  });

  it('both changed → Toverse wins, with both values logged', async () => {
    const h = await pair();
    h.dispatch({ type: 'SET_ITEM_NAME', id: 't1', name: 'Rent' });
    editReminder(h, reminder => {
      reminder.title = 'Landlord';
    });
    const out = await h.compute();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, title: 'Rent' }]);
    expect(out.storeOps).toEqual([]);
    const conflict = logOf(out, 'conflict');
    expect(conflict).toHaveLength(1);
    expect(conflict[0]).toContain('Rent');
    expect(conflict[0]).toContain('Landlord');
  });

  it('both changed to the same value → nothing, shadow follows', async () => {
    const h = await pair();
    h.dispatch({ type: 'SET_ITEM_NAME', id: 't1', name: 'Same' });
    editReminder(h, reminder => {
      reminder.title = 'Same';
    });
    const out = await h.compute();
    expect(isQuiet(out)).toBe(true);
    expect(out.nextShadow.t1.name).toBe('Same');
  });

  it('both changed, outbound off → the shadow follows Reminders and Toverse keeps its value', async () => {
    const h = await pair({ outbound: false });
    h.dispatch({ type: 'SET_ITEM_NAME', id: 't1', name: 'Rent' });
    editReminder(h, reminder => {
      reminder.title = 'Landlord';
    });
    await h.run();
    expect(h.task('t1').name).toBe('Rent');
    expect(isQuiet(await h.compute())).toBe(true);
    h.settings = { ...h.settings, outbound: true };
    await h.run();
    expect(h.adapter.getReminder('r1')!.title).toBe('Rent'); // Toverse wins, as soon as it may send
  });

  it('a blank Toverse name and Reminders\' "New Reminder" are the same title', async () => {
    const h = await pair({ task: { name: '' }, reminder: { title: '' } });
    expect(isQuiet(await h.compute())).toBe(true);
    h.dispatch({ type: 'SET_ITEM_NAME', id: 't1', name: '' });
    expect(isQuiet(await h.compute())).toBe(true);
  });
});

describe('three-way merge, notes (§8.3, §7 `notes` row)', () => {
  it('Toverse only → written, with an empty note written as null', async () => {
    const h = await pair({ task: { notes: 'x' }, reminder: { notes: 'x' } });
    h.dispatch({ type: 'SET_ITEM_NOTES', id: 't1', notes: 'y' });
    expect((await h.compute()).upserts).toEqual([
      { taskId: 't1', id: 'r1', listId: L_A, notes: 'y' }
    ]);
    h.dispatch({ type: 'SET_ITEM_NOTES', id: 't1', notes: '' });
    expect((await h.compute()).upserts).toEqual([
      { taskId: 't1', id: 'r1', listId: L_A, notes: null }
    ]);
  });

  it('Reminders only → written to Toverse, null reading as empty', async () => {
    const h = await pair({ task: { notes: 'x' }, reminder: { notes: 'x' } });
    editReminder(h, reminder => {
      reminder.notes = null;
    });
    expect((await h.compute()).storeOps).toEqual([
      { type: 'updateTask', id: 't1', patch: { notes: '' } }
    ]);
  });

  it('null and empty are the same note', async () => {
    const h = await pair({ task: { notes: '' }, reminder: { notes: null } });
    expect(isQuiet(await h.compute())).toBe(true);
    editReminder(h, reminder => {
      reminder.notes = '';
    });
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('both changed → Toverse wins', async () => {
    const h = await pair();
    h.dispatch({ type: 'SET_ITEM_NOTES', id: 't1', notes: 'toverse' });
    editReminder(h, reminder => {
      reminder.notes = 'reminders';
    });
    const out = await h.compute();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, notes: 'toverse' }]);
    expect(logOf(out, 'conflict')).toHaveLength(1);
  });
});

describe('three-way merge, completion (§8.3, R10)', () => {
  it('Toverse completes → the reminder is completed', async () => {
    const h = await pair();
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'completed' });
    const out = await h.compute();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, completed: true }]);
    expect(out.nextShadow.t1).toMatchObject({ completed: true, canceledInToverse: false });
  });

  it('Toverse reopens → the reminder is reopened', async () => {
    const h = await pair({
      task: { status: 'completed', processedAt: NOW },
      reminder: { completed: true, completionDate: NOW.toISOString() }
    });
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'new' });
    expect((await h.compute()).upserts).toEqual([
      { taskId: 't1', id: 'r1', listId: L_A, completed: false }
    ]);
  });

  it('Reminders completes → markItemsAs completed', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.completed = true;
      reminder.completionDate = NOW.toISOString();
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([{ type: 'markItemsAs', ids: ['t1'], status: 'completed' }]);
    expect(out.nextShadow.t1.completed).toBe(true);
  });

  it('Reminders reopens → markItemsAs new', async () => {
    const h = await pair({
      task: { status: 'completed', processedAt: NOW },
      reminder: { completed: true, completionDate: NOW.toISOString() }
    });
    editReminder(h, reminder => {
      reminder.completed = false;
    });
    expect((await h.compute()).storeOps).toEqual([
      { type: 'markItemsAs', ids: ['t1'], status: 'new' }
    ]);
  });

  it('completing from Reminders sets processedAt through markItemsAs (DATA_MODEL §3.1)', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.completed = true;
      reminder.completionDate = NOW.toISOString();
    });
    await h.run();
    expect(h.task('t1').status).toBe('completed');
    expect(h.task('t1').processedAt).toBeInstanceOf(Date);
  });

  it('both completed → nothing', async () => {
    const h = await pair();
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'completed' });
    editReminder(h, reminder => {
      reminder.completed = true;
      reminder.completionDate = NOW.toISOString();
    });
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('completed wins: completed in Toverse beats a reopen in Reminders', async () => {
    // Both sides changed from "completed": Toverse flips completed → canceled, Reminders reopens.
    const h = await pair({
      task: { status: 'completed', processedAt: NOW },
      reminder: { completed: true, completionDate: NOW.toISOString() }
    });
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'canceled' });
    editReminder(h, reminder => {
      reminder.completed = false;
    });
    const out = await h.compute();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, completed: true }]);
    expect(out.storeOps).toEqual([]);
    expect(logOf(out, 'conflict')).toHaveLength(1);
  });

  it('completed wins: completed in Reminders beats a stale Toverse state', async () => {
    // Toverse is still "new" (unchanged) and Reminders completed: that is a plain Reminders-only change; the
    // case where Toverse also changed (an edit that does not touch status) merges field by field.
    const h = await pair();
    h.dispatch({ type: 'SET_ITEM_NAME', id: 't1', name: 'Pay rent!' });
    editReminder(h, reminder => {
      reminder.completed = true;
      reminder.completionDate = NOW.toISOString();
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([{ type: 'markItemsAs', ids: ['t1'], status: 'completed' }]);
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, title: 'Pay rent!' }]);
  });

  it('canceled in Toverse completes the reminder, and the reverse pass does not flip it to completed', async () => {
    const h = await pair();
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'canceled' });
    const out = await h.run();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, completed: true }]);
    expect(out.nextShadow.t1).toMatchObject({ completed: true, canceledInToverse: true });
    expect(h.adapter.getReminder('r1')!.completed).toBe(true);
    expect(isQuiet(await h.compute())).toBe(true);
    expect(h.task('t1').status).toBe('canceled');
  });

  it('a canceled task reopened in Reminders becomes new', async () => {
    const h = await pair();
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'canceled' });
    await h.run();
    editReminder(h, reminder => {
      reminder.completed = false;
    });
    expect((await h.compute()).storeOps).toEqual([
      { type: 'markItemsAs', ids: ['t1'], status: 'new' }
    ]);
  });

  it('completed → canceled in Toverse needs no write to Reminders but is remembered', async () => {
    const h = await pair({
      task: { status: 'completed', processedAt: NOW },
      reminder: { completed: true, completionDate: NOW.toISOString() }
    });
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'canceled' });
    const out = await h.compute();
    expect(out.upserts).toEqual([]);
    expect(out.nextShadow.t1.canceledInToverse).toBe(true);
  });

  it('outbound off: a Toverse completion is not sent and not reverted', async () => {
    const h = await pair({ outbound: false });
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'completed' });
    const out = await h.run();
    expect(out.upserts).toEqual([]);
    expect(h.task('t1').status).toBe('completed');
    expect(isQuiet(await h.compute())).toBe(true);
  });
});

describe('three-way merge, scheduled date (§8.3, §7 `when` row)', () => {
  it('Toverse schedules upcoming → the reminder gets that due date', async () => {
    const h = await pair();
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'upcoming', date: dayDate(6) });
    const out = await h.compute();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, due: { date: day(6) } }]);
    expect(out.nextShadow.t1.due).toEqual({ date: day(6) });
  });

  it('Toverse moves a task to today → due today', async () => {
    const h = await pair();
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'today' });
    expect((await h.compute()).upserts[0].due).toEqual({ date: day(0) });
  });

  it('Toverse clears the date → the due date is cleared', async () => {
    const h = await pair({
      task: { when: 'upcoming', upcomingAt: dayDate(6) },
      reminder: { due: { date: day(6) } }
    });
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'anytime' });
    expect((await h.compute()).upserts).toEqual([
      { taskId: 't1', id: 'r1', listId: L_A, due: null }
    ]);
  });

  it("keeps the reminder's time of day when Toverse changes only the date", async () => {
    const h = await pair({
      task: { when: 'upcoming', upcomingAt: dayDate(6) },
      reminder: { due: { date: day(6), time: '17:30' } }
    });
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'upcoming', date: dayDate(8) });
    const out = await h.compute();
    expect(out.upserts[0].due).toEqual({ date: day(8), time: '17:30' });
    expect(out.nextShadow.t1.due).toEqual({ date: day(8), time: '17:30' });
  });

  it('Toverse never invents a time', async () => {
    const h = await pair();
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'upcoming', date: dayDate(2) });
    const out = await h.compute();
    expect(out.upserts[0].due).toStrictEqual({ date: day(2) });
  });

  it('anytime ⇄ someday is not a due-date change', async () => {
    const h = await pair();
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'someday' });
    expect(isQuiet(await h.compute())).toBe(true);
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'anytime' });
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('Reminders sets a future due date → setItemsWhen upcoming', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.due = { date: day(5) };
    });
    const out = await h.compute();
    expect(out.storeOps).toHaveLength(1);
    const op = out.storeOps[0];
    if (op.type !== 'setItemsWhen') throw new Error('expected setItemsWhen');
    expect(op).toMatchObject({ ids: ['t1'], when: 'upcoming' });
    expect(localDateString(op.date!)).toBe(day(5));
  });

  it('Reminders sets due today or overdue → today', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.due = { date: day(-4), time: '09:00' };
    });
    expect((await h.compute()).storeOps).toEqual([
      { type: 'setItemsWhen', ids: ['t1'], when: 'today', date: null }
    ]);
  });

  it('Reminders clears the due date → anytime, but someday stays someday', async () => {
    const h = await pair({
      task: { when: 'upcoming', upcomingAt: dayDate(6) },
      reminder: { due: { date: day(6) } }
    });
    editReminder(h, reminder => {
      reminder.due = null;
    });
    expect((await h.compute()).storeOps).toEqual([
      { type: 'setItemsWhen', ids: ['t1'], when: 'anytime', date: null }
    ]);

    const someday = await pair({ task: { when: 'someday' } });
    editReminder(someday, reminder => {
      reminder.due = { date: day(3) };
    });
    await someday.run();
    expect(someday.task('t1').when).toBe('upcoming');
    editReminder(someday, reminder => {
      reminder.due = null;
    });
    await someday.run();
    expect(someday.task('t1').when).toBe('anytime');
  });

  it('only the time of day changed in Reminders → the shadow follows, Toverse is untouched', async () => {
    const h = await pair({
      task: { when: 'upcoming', upcomingAt: dayDate(6) },
      reminder: { due: { date: day(6), time: '09:00' } }
    });
    editReminder(h, reminder => {
      reminder.due = { date: day(6), time: '18:45' };
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.upserts).toEqual([]);
    expect(out.nextShadow.t1.due).toEqual({ date: day(6), time: '18:45' });
  });

  it("both changed → Toverse wins, keeping the reminder's time", async () => {
    const h = await pair({
      task: { when: 'upcoming', upcomingAt: dayDate(6) },
      reminder: { due: { date: day(6), time: '09:00' } }
    });
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'upcoming', date: dayDate(10) });
    editReminder(h, reminder => {
      reminder.due = { date: day(20), time: '09:00' };
    });
    const out = await h.compute();
    expect(out.upserts[0].due).toEqual({ date: day(10), time: '09:00' });
    expect(out.storeOps).toEqual([]);
    expect(logOf(out, 'conflict')).toHaveLength(1);
  });

  it('a today task is not "changed" when midnight passes', async () => {
    const h = await pair({ task: { when: 'today' }, reminder: { due: { date: day(0) } } });
    h.now = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 1, 8, 0, 0);
    expect(isQuiet(await h.compute())).toBe(true);
    h.now = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 9, 8, 0, 0);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('an overdue reminder and a today task agree', async () => {
    const h = await pair({ task: { when: 'today' }, reminder: { due: { date: day(-5) } } });
    expect(isQuiet(await h.compute())).toBe(true);
    editReminder(h, reminder => {
      reminder.due = { date: day(-2) };
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]); // still "today" in Toverse
    expect(out.nextShadow.t1.due).toEqual({ date: day(-2) });
  });

  it('an upcoming task whose date arrived is not changed, in either app', async () => {
    const h = await pair({
      task: { when: 'upcoming', upcomingAt: dayDate(3) },
      reminder: { due: { date: day(3) } }
    });
    h.now = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 5, 8, 0, 0);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('keeps unsent date changes pending while outbound is off', async () => {
    const h = await pair({ outbound: false });
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'upcoming', date: dayDate(6) });
    await h.run();
    expect(h.task('t1').when).toBe('upcoming');
    expect(h.adapter.getReminder('r1')!.due).toBeNull();
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('an Inbox to-do scheduled in Toverse keeps its link and flows back as a date (§9.2)', async () => {
    const h = make({
      tasks: [makeTask({ id: 't1', name: 'Idea', isInbox: true })],
      reminders: [makeReminder({ id: 'r1', title: 'Idea', listId: L_INBOX })]
    });
    await h.run();
    h.dispatch({ type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'upcoming', date: dayDate(4) }); // clears isInbox
    expect(h.task('t1').isInbox).toBe(false);
    const out = await h.run();
    expect(out.log.filter(entry => entry.kind === 'unlink')).toEqual([]);
    expect(h.adapter.getReminder('r1')!.due).toEqual({ date: day(4) });
    expect(h.link('t1')?.retired).toBe(false);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('a reminder rescheduled in Reminders stays in the Toverse Inbox (a plain patch, not setItemsWhen)', async () => {
    const h = make({
      tasks: [makeTask({ id: 't1', name: 'Idea', isInbox: true })],
      reminders: [makeReminder({ id: 'r1', title: 'Idea', listId: L_INBOX })]
    });
    await h.run();
    editReminder(h, reminder => {
      reminder.due = { date: day(4) };
    });
    const out = await h.run();
    expect(out.storeOps).toMatchObject([{ type: 'updateTask', id: 't1' }]);
    expect(h.task('t1').isInbox).toBe(true);
    expect(h.task('t1').when).toBe('upcoming');
  });

  it('does not reopen a completed task when a due date arrives from Reminders', async () => {
    const h = await pair({
      task: { status: 'completed', processedAt: NOW },
      reminder: { completed: true, completionDate: NOW.toISOString() }
    });
    editReminder(h, reminder => {
      reminder.due = { date: day(4) };
    });
    await h.run();
    expect(h.task('t1').status).toBe('completed');
    expect(h.task('t1').when).toBe('upcoming');
  });
});

describe('three-way merge, list (§8.3, §7 `isInbox`/`projectId` row)', () => {
  it('Toverse moves a task to another paired project → the reminder moves', async () => {
    const h = await pair();
    h.dispatch({ type: 'MOVE_TASKS_TO_PROJECT', ids: ['t1'], projectId: 'proj-b' });
    const out = await h.compute();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_B }]);
    expect(out.nextShadow.t1.listId).toBe(L_B);
    await h.run();
    expect(h.link('t1')!.listId).toBe(L_B);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('Toverse moves a task to the Inbox → the reminder moves to the Inbox list', async () => {
    const h = await pair();
    h.dispatch({ type: 'MOVE_TASKS_TO_INBOX', ids: ['t1'] });
    expect((await h.compute()).upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_INBOX }]);
  });

  it('Reminders moves a reminder to another paired list → moveTasksToProject', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.listId = L_B;
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([
      { type: 'moveTasksToProject', ids: ['t1'], projectId: 'proj-b' }
    ]);
    expect(out.nextShadow.t1.listId).toBe(L_B);
    expect(out.nextLinks[0].listId).toBe(L_B);
  });

  it('Reminders moves a reminder to the Inbox list → moveTasksToInbox, and the date survives the move', async () => {
    const h = await pair({
      task: { when: 'upcoming', upcomingAt: dayDate(5) },
      reminder: { due: { date: day(5) } }
    });
    editReminder(h, reminder => {
      reminder.listId = L_INBOX;
    });
    const out = await h.compute();
    expect(out.storeOps.map(op => op.type)).toEqual(['moveTasksToInbox', 'updateTask']);
    await h.run();
    expect(h.task('t1')).toMatchObject({ isInbox: true, projectId: null, when: 'upcoming' });
    expect(localDateString(h.task('t1').upcomingAt!)).toBe(day(5));
    expect(isQuiet(await h.compute())).toBe(true);
    expect(h.adapter.getReminder('r1')!.due).toEqual({ date: day(5) }); // never cleared
  });

  it('both moved to different lists → Toverse wins', async () => {
    const h = await pair();
    h.dispatch({ type: 'MOVE_TASKS_TO_INBOX', ids: ['t1'] });
    editReminder(h, reminder => {
      reminder.listId = L_B;
    });
    const out = await h.compute();
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_INBOX }]);
    expect(out.storeOps).toEqual([]);
    expect(logOf(out, 'conflict')).toHaveLength(1);
  });

  it('a reminder moved to an unpaired list unlinks the task and leaves it where it is', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.listId = L_X;
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.upserts).toEqual([]);
    expect(out.removals).toEqual([]);
    expect(out.nextLinks).toEqual([
      expect.objectContaining({ taskId: 't1', retired: true, retiredReason: 'unpaired' })
    ]);
    expect(logOf(out, 'unlink')).toHaveLength(1);
    await h.run();
    // Nothing more happens, and in particular no duplicate reminder appears.
    expect(isQuiet(await h.compute())).toBe(true);
    expect(h.adapter.all()).toHaveLength(1);
  });

  it('moved back from the unpaired list, the reminder re-links instead of duplicating (by external id)', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.listId = L_X;
    });
    await h.run();
    editReminder(h, reminder => {
      reminder.listId = L_A;
      reminder.title = 'Pay rent (edited meanwhile)';
      reminder.id = 'r1-new-local-id'; // EventKit gave it a new device-local identifier
    });
    const out = await h.run();
    expect(out.storeOps.filter(op => op.type === 'createTask')).toEqual([]);
    expect(h.data.tasks).toHaveLength(1);
    expect(h.task('t1').name).toBe('Pay rent (edited meanwhile)');
    expect(h.link('t1')).toMatchObject({ reminderId: 'r1-new-local-id', retired: false });
    expect(h.links.filter(link => link.taskId === 't1')).toHaveLength(1);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('moved back with the same local id, the reminder re-links too', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.listId = L_X;
      reminder.externalId = null;
    });
    await h.run();
    editReminder(h, reminder => {
      reminder.listId = L_B;
    });
    await h.run();
    expect(h.data.tasks).toHaveLength(1);
    expect(h.task('t1').projectId).toBe('proj-b');
    expect(h.adapter.all()).toHaveLength(1);
  });

  it('a task moved to an unpaired project unlinks and leaves its reminder', async () => {
    const h = await pair();
    h.dispatch({ type: 'MOVE_TASKS_TO_PROJECT', ids: ['t1'], projectId: 'proj-c' });
    const out = await h.compute();
    expect(out.upserts).toEqual([]);
    expect(out.removals).toEqual([]);
    expect(logOf(out, 'unlink')).toHaveLength(1);
    await h.run();
    expect(h.adapter.all()).toHaveLength(1);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('a task moved out and back into a paired project re-links with the reminder it left behind', async () => {
    const h = await pair();
    h.dispatch({ type: 'MOVE_TASKS_TO_PROJECT', ids: ['t1'], projectId: 'proj-c' });
    await h.run();
    h.dispatch({ type: 'MOVE_TASKS_TO_PROJECT', ids: ['t1'], projectId: 'proj-a' });
    await h.run();
    expect(h.adapter.all()).toHaveLength(1);
    expect(h.link('t1')).toMatchObject({ reminderId: 'r1', retired: false });
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('a task that left the synced lists and whose reminder vanished gets a fresh reminder when it returns', async () => {
    const h = await pair();
    h.dispatch({ type: 'MOVE_TASKS_TO_PROJECT', ids: ['t1'], projectId: 'proj-c' });
    await h.run();
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, draft.reminders.length);
    });
    await h.run(); // the retired link's reminder is gone: the link is dropped
    expect(h.links).toEqual([]);
    h.dispatch({ type: 'MOVE_TASKS_TO_PROJECT', ids: ['t1'], projectId: 'proj-a' });
    await h.run();
    expect(h.adapter.all()).toHaveLength(1);
    expect(h.link('t1')).toBeDefined();
  });
});

describe('deletes (§8.4, R12)', () => {
  it('a reminder missing from the snapshot trashes the task and retires the link', async () => {
    const h = await pair();
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, 1);
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([{ type: 'deleteItems', ids: ['t1'] }]);
    expect(out.nextLinks).toEqual([
      expect.objectContaining({ taskId: 't1', retired: true, retiredReason: 'deleted' })
    ]);
    expect(out.nextShadow.t1).toBeUndefined();
    expect(out.upserts).toEqual([]); // the trashed task is not given a new reminder
    await h.run();
    expect(h.task('t1').isDeleted).toBe(true);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('does nothing more when the task is already in the Trash', async () => {
    const h = await pair();
    h.dispatch({ type: 'DELETE_ITEMS', ids: ['t1'] });
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, 1);
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.removals).toEqual([]);
    expect(out.nextLinks[0].retired).toBe(true);
  });

  it('never reads a missing reminder as deleted after a failed fetch', async () => {
    const h = await pair();
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, 1);
    });
    h.fetchSucceeded = false;
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.nextLinks[0].retired).toBe(false);
  });

  it('does not delete when the reminder is only in an unpaired list now', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.listId = L_X;
    });
    expect((await h.compute()).storeOps).toEqual([]);
  });

  it('a task trashed in Toverse removes the reminder and retires the link', async () => {
    const h = await pair();
    h.dispatch({ type: 'DELETE_ITEMS', ids: ['t1'] });
    const out = await h.compute();
    expect(out.removals).toEqual(['r1']);
    expect(out.upserts).toEqual([]);
    expect(out.nextLinks).toEqual([
      expect.objectContaining({ taskId: 't1', retired: true, retiredReason: 'deleted' })
    ]);
    await h.run();
    expect(h.adapter.all()).toEqual([]);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('completes the reminder instead when deleteBehavior is "complete", and never re-imports it', async () => {
    const h = await pair({ settings: { deleteBehavior: 'complete' } });
    h.dispatch({ type: 'DELETE_ITEMS', ids: ['t1'] });
    const out = await h.compute();
    expect(out.removals).toEqual([]);
    expect(out.upserts).toEqual([{ taskId: 't1', id: 'r1', listId: L_A, completed: true }]);
    await h.run();
    expect(h.adapter.getReminder('r1')!.completed).toBe(true);
    // The completed reminder stays in Reminders, matched to the retired link: not imported as a new task.
    const next = await h.compute();
    expect(next.storeOps).toEqual([]);
    expect(h.data.tasks).toHaveLength(1);
  });

  it('emptying the Trash afterwards does nothing more in Reminders', async () => {
    const h = await pair();
    h.dispatch({ type: 'DELETE_ITEMS', ids: ['t1'] });
    await h.run();
    h.dispatch({ type: 'DESTROY_DELETED_ITEMS' });
    expect(h.data.tasks).toEqual([]);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('a task purged before the bridge ran still removes its reminder', async () => {
    const h = await pair();
    h.dispatch({ type: 'DELETE_ITEMS', ids: ['t1'] }, { type: 'DESTROY_DELETED_ITEMS' });
    const out = await h.compute();
    expect(out.removals).toEqual(['r1']);
    await h.run();
    // The link stays, retired, so a reminder completed instead of removed is never re-imported.
    expect(h.links).toEqual([expect.objectContaining({ taskId: 't1', retired: true })]);
    expect(h.shadow).toEqual({});
  });

  it('with outbound off, a trashed task keeps its link until sending is on, and a restore then just works', async () => {
    const h = await pair({ outbound: false });
    h.dispatch({ type: 'DELETE_ITEMS', ids: ['t1'] });
    const out = await h.run();
    expect(out.removals).toEqual([]);
    expect(h.link('t1')).toBeDefined();
    h.dispatch({ type: 'UNDELETE_ITEMS', ids: ['t1'] });
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('a task restored from the Trash with a retired link is treated as new', async () => {
    const h = await pair();
    h.dispatch({ type: 'DELETE_ITEMS', ids: ['t1'] });
    await h.run();
    expect(h.adapter.all()).toEqual([]);
    h.dispatch({ type: 'UNDELETE_ITEMS', ids: ['t1'] });
    const out = await h.run();
    expect(out.upserts).toHaveLength(1);
    expect(out.upserts[0].id).toBeUndefined();
    expect(h.adapter.all()).toHaveLength(1);
    expect(h.link('t1')).toBeDefined();
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('a restored task is not recreated in Reminders while outbound is off', async () => {
    const h = await pair({ outbound: false });
    editReminder(h, () => undefined);
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, 1);
    });
    await h.run(); // task trashed
    expect(h.task('t1').isDeleted).toBe(true);
    h.dispatch({ type: 'UNDELETE_ITEMS', ids: ['t1'] });
    expect((await h.compute()).upserts).toEqual([]);
  });

  it('leaves a completed task alone when its reminder drops out of the completed window', async () => {
    const h = await pair({
      task: { status: 'completed', processedAt: NOW },
      reminder: { completed: true, completionDate: NOW.toISOString() }
    });
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, 1);
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.nextLinks[0].retired).toBe(false);
  });

  it('treats a reopened to-do whose reminder aged out as new', async () => {
    const h = await pair({
      task: { status: 'completed', processedAt: NOW },
      reminder: { completed: true, completionDate: NOW.toISOString() }
    });
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, 1);
    });
    h.dispatch({ type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'new' });
    const out = await h.run();
    expect(out.storeOps).toEqual([]); // not trashed
    expect(out.upserts).toHaveLength(1); // a fresh reminder
    expect(h.task('t1').isDeleted).toBe(false);
  });

  it('a retired link whose reminder resurfaces in a deleted state is ignored, not re-imported', async () => {
    const h = await pair();
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(0, 1);
    });
    await h.run(); // task trashed, link retired(deleted)
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'r1', title: 'Pay rent', listId: L_A }));
    });
    const out = await h.compute();
    expect(out.storeOps).toEqual([]);
    expect(out.upserts).toEqual([]);
  });

  it('a retired link to a purged task lets the reminder come back as a new task', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.listId = L_X;
    });
    await h.run();
    h.dispatch({ type: 'DELETE_ITEMS', ids: ['t1'] }, { type: 'DESTROY_DELETED_ITEMS' });
    editReminder(h, reminder => {
      reminder.listId = L_A;
    });
    const out = await h.run();
    expect(out.storeOps.filter(op => op.type === 'createTask')).toHaveLength(1);
    expect(h.links.filter(link => link.taskId === 't1')).toEqual([]);
  });
});

describe('deadline alarm (§7.1)', () => {
  it('adds an alarm when a linked task gets a deadline', async () => {
    const h = await pair({ settings: { deadlineAlarmTime: '08:30' } });
    h.dispatch({ type: 'SET_ITEMS_DEADLINE', ids: ['t1'], deadline: dayDate(10) });
    const out = await h.compute();
    expect(out.upserts).toEqual([
      {
        taskId: 't1',
        id: 'r1',
        listId: L_A,
        deadlineAlarmDate: day(10),
        previousDeadlineAlarmDate: null,
        deadlineAlarmTime: '08:30'
      }
    ]);
    expect(out.nextShadow.t1.deadlineAlarmDate).toBe(day(10));
    await h.run();
    expect(h.adapter.getAlarms('r1')).toEqual([{ date: day(10), time: '08:30' }]);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it("replaces the alarm when the deadline moves, and leaves the user's alarms alone", async () => {
    const h = await pair();
    h.adapter.simulateExternalChange(draft => {
      draft.alarms.r1 = [
        { date: day(10), time: '07:00' }, // a user alarm on the same day, another time
        { date: day(2), time: '09:00' } // and one on another day, at the bridge's time
      ];
    });
    h.dispatch({ type: 'SET_ITEMS_DEADLINE', ids: ['t1'], deadline: dayDate(10) });
    await h.run();
    expect(h.adapter.getAlarms('r1')).toEqual([
      { date: day(10), time: '07:00' },
      { date: day(2), time: '09:00' },
      { date: day(10), time: '09:00' }
    ]);
    h.dispatch({ type: 'SET_ITEMS_DEADLINE', ids: ['t1'], deadline: dayDate(12) });
    const out = await h.compute();
    expect(out.upserts[0]).toMatchObject({
      deadlineAlarmDate: day(12),
      previousDeadlineAlarmDate: day(10)
    });
    await h.run();
    expect(h.adapter.getAlarms('r1')).toEqual([
      { date: day(10), time: '07:00' },
      { date: day(2), time: '09:00' },
      { date: day(12), time: '09:00' }
    ]);
    expect(isQuiet(await h.compute())).toBe(true);
  });

  it('removes the alarm when the deadline is cleared', async () => {
    const h = await pair({ task: { deadline: dayDate(10) } });
    expect(h.adapter.getAlarms('r1')).toEqual([{ date: day(10), time: '09:00' }]);
    h.dispatch({ type: 'SET_ITEMS_DEADLINE', ids: ['t1'], deadline: null });
    const out = await h.compute();
    expect(out.upserts[0]).toMatchObject({
      deadlineAlarmDate: null,
      previousDeadlineAlarmDate: day(10)
    });
    await h.run();
    expect(h.adapter.getAlarms('r1')).toEqual([]);
    expect(h.shadow.t1.deadlineAlarmDate).toBeNull();
  });

  it('does not re-assert the alarm on every run: a user who dismissed it is not fought', async () => {
    const h = await pair({ task: { deadline: dayDate(10) } });
    h.adapter.simulateExternalChange(draft => {
      delete draft.alarms.r1;
    });
    const out = await h.compute();
    expect(isQuiet(out)).toBe(true);
    await h.run();
    expect(h.adapter.getAlarms('r1')).toEqual([]);
  });

  it('never reads the alarm back: editing it in Reminders changes nothing in Toverse', async () => {
    const h = await pair({ task: { deadline: dayDate(10) } });
    h.adapter.simulateExternalChange(draft => {
      draft.alarms.r1 = [{ date: day(20), time: '12:00' }];
    });
    expect(isQuiet(await h.compute())).toBe(true);
    expect(h.task('t1').deadline).toEqual(dayDate(10));
  });

  it('is not sent while outbound is off, and goes out once it is on', async () => {
    const h = await pair({ outbound: false });
    h.dispatch({ type: 'SET_ITEMS_DEADLINE', ids: ['t1'], deadline: dayDate(10) });
    const out = await h.run();
    expect(out.upserts).toEqual([]);
    expect(out.nextShadow.t1.deadlineAlarmDate).toBeNull();
    expect(isQuiet(await h.compute())).toBe(true);
    h.settings = { ...h.settings, outbound: true };
    await h.run();
    expect(h.adapter.getAlarms('r1')).toEqual([{ date: day(10), time: '09:00' }]);
  });

  it('rides along on a create', async () => {
    const h = make({
      tasks: [makeTask({ id: 't1', name: 'Taxes', projectId: 'proj-a', deadline: dayDate(30) })],
      settings: { deadlineAlarmTime: '10:15' }
    });
    const out = await h.run();
    expect(out.upserts[0]).toMatchObject({
      deadlineAlarmDate: day(30),
      deadlineAlarmTime: '10:15'
    });
    expect(h.adapter.getAlarms(h.link('t1')!.reminderId)).toEqual([
      { date: day(30), time: '10:15' }
    ]);
    expect(h.adapter.all()[0].due).toBeNull(); // a deadline without a scheduled date: an alarm, no due date
  });

  it('leaves a reminder without a deadline free of alarm keys', async () => {
    const h = make({ tasks: [makeTask({ id: 't1', name: 'Taxes', projectId: 'proj-a' })] });
    const out = await h.compute();
    expect('deadlineAlarmDate' in out.upserts[0]).toBe(false);
  });
});

describe('deletes and moves outside the happy path', () => {
  it('moves a completed task between lists without reopening it', async () => {
    const h = await pair({
      task: { status: 'completed', processedAt: NOW },
      reminder: { completed: true, completionDate: NOW.toISOString() }
    });
    editReminder(h, reminder => {
      reminder.listId = L_B;
    });
    await h.run();
    expect(h.task('t1')).toMatchObject({ status: 'completed', projectId: 'proj-b' });
  });
});

describe('dry run (§9.3)', () => {
  it('computes the preview and nothing else', async () => {
    const h = make({
      tasks: [
        makeTask({ id: 't1', name: 'Renew passport', projectId: 'proj-a' }),
        makeTask({ id: 't2', name: 'Only here', projectId: 'proj-b' })
      ],
      reminders: [
        makeReminder({ id: 'r1', title: 'renew passport', listId: L_A }),
        makeReminder({ id: 'r2', title: 'From Siri', listId: L_INBOX }),
        makeReminder({ id: 'r3', title: 'From Siri 2', listId: L_B }),
        makeReminder({ id: 'r4', title: 'repeats', listId: L_B, hasRecurrence: true }),
        makeReminder({ id: 'r5', title: 'elsewhere', listId: L_X })
      ]
    });
    const out = await h.compute({ dryRun: true });
    expect(out.storeOps).toEqual([]);
    expect(out.upserts).toEqual([]);
    expect(out.removals).toEqual([]);
    expect(out.log).toEqual([]);
    expect(out.nextLinks).toEqual([]);
    expect(out.nextShadow).toEqual({});
    expect(out.preview).toEqual({
      toToverse: [
        { title: 'From Siri', target: { kind: 'inbox' } },
        { title: 'From Siri 2', target: { kind: 'project', projectId: 'proj-b' } }
      ],
      toReminders: [{ name: 'Only here', listId: L_B }],
      linkedTwins: [{ name: 'Renew passport' }],
      repeatingSkipped: 1,
      unpairedListsSeen: [L_X]
    });
  });

  it('matches what a real run does', async () => {
    const h = make({
      tasks: [makeTask({ id: 't1', name: 'Only here', projectId: 'proj-b' })],
      reminders: [makeReminder({ id: 'r2', title: 'From Siri', listId: L_INBOX })]
    });
    const dry = await h.compute({ dryRun: true });
    const real = await h.compute();
    expect(real.preview).toEqual(dry.preview);
    expect(real.storeOps).toHaveLength(1);
    expect(real.upserts).toHaveLength(1);
  });
});

describe('ordering of store ops (§8.5)', () => {
  it('puts creates first, then updates, schedules and marks, then deletes', async () => {
    const h = make({
      tasks: [
        makeTask({ id: 't1', name: 'a', projectId: 'proj-a' }),
        makeTask({ id: 't2', name: 'b', projectId: 'proj-a' }),
        makeTask({ id: 't3', name: 'c', projectId: 'proj-a' })
      ],
      reminders: [
        makeReminder({ id: 'r1', title: 'a', listId: L_A }),
        makeReminder({ id: 'r2', title: 'b', listId: L_A }),
        makeReminder({ id: 'r3', title: 'c', listId: L_A })
      ]
    });
    await h.run();
    editReminder(
      h,
      reminder => {
        reminder.title = 'a2';
      },
      'r1'
    );
    editReminder(
      h,
      reminder => {
        reminder.completed = true;
        reminder.completionDate = NOW.toISOString();
      },
      'r2'
    );
    h.adapter.simulateExternalChange(draft => {
      draft.reminders.splice(
        draft.reminders.findIndex(reminder => reminder.id === 'r3'),
        1
      );
      draft.reminders.push(makeReminder({ id: 'r9', title: 'new', listId: L_INBOX }));
    });
    const out = await h.compute();
    expect(out.storeOps.map(op => op.type)).toEqual([
      'createTask',
      'updateTask',
      'markItemsAs',
      'deleteItems'
    ]);
  });

  it('batches the same op over several tasks', async () => {
    const h = make({
      tasks: [
        makeTask({ id: 't1', name: 'a', projectId: 'proj-a' }),
        makeTask({ id: 't2', name: 'b', projectId: 'proj-a' })
      ],
      reminders: [
        makeReminder({ id: 'r1', title: 'a', listId: L_A }),
        makeReminder({ id: 'r2', title: 'b', listId: L_A })
      ]
    });
    await h.run();
    for (const id of ['r1', 'r2']) {
      editReminder(
        h,
        reminder => {
          reminder.completed = true;
          reminder.completionDate = NOW.toISOString();
        },
        id
      );
    }
    expect((await h.compute()).storeOps).toEqual([
      { type: 'markItemsAs', ids: ['t1', 't2'], status: 'completed' }
    ]);
  });
});

describe('does not mutate its input', () => {
  it('leaves links, shadow and data untouched', async () => {
    const h = await pair();
    editReminder(h, reminder => {
      reminder.listId = L_X;
      reminder.title = 'changed';
    });
    const before = structuredClone({ links: h.links, shadow: h.shadow, data: h.data });
    await h.compute();
    expect({ links: h.links, shadow: h.shadow, data: h.data }).toEqual(before);
  });
});

describe('convergence and idempotence (R16)', () => {
  it('a second run with no external change produces zero writes, whatever the first one did', async () => {
    const h = make({
      tasks: [
        makeTask({
          id: 't1',
          name: 'Plan',
          projectId: 'proj-a',
          when: 'today',
          deadline: dayDate(9)
        }),
        makeTask({ id: 't2', name: 'Inbox idea', isInbox: true, notes: 'n' }),
        makeTask({ id: 't3', name: 'Elsewhere', projectId: 'proj-c' })
      ],
      reminders: [
        makeReminder({
          id: 'r1',
          title: 'From Siri',
          listId: L_INBOX,
          due: { date: day(2), time: '09:00' }
        }),
        makeReminder({ id: 'r2', title: 'plan', listId: L_A, notes: 'bring laptop' }),
        makeReminder({ id: 'r3', title: 'water plants', listId: L_A, hasRecurrence: true }),
        makeReminder({ id: 'r4', title: 'milk', listId: L_X })
      ]
    });
    const first = await h.run();
    expect(isQuiet(first)).toBe(false);
    const second = await h.run();
    expect(isQuiet(second)).toBe(true);
    expect(second.nextShadow).toEqual(h.shadow);
  });

  it("replaying a run's output into the adapter and the store, then reconciling, is a no-op", async () => {
    const h = await pair();
    h.dispatch(
      { type: 'SET_ITEM_NAME', id: 't1', name: 'Renamed' },
      { type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'upcoming', date: dayDate(3) },
      { type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'canceled' }
    );
    editReminder(h, reminder => {
      reminder.notes = 'from reminders';
      reminder.due = { date: day(8), time: '10:00' };
    });
    await h.run(); // computes, writes to the fake adapter, applies the store ops through the real reducer
    const again = await h.compute();
    expect(isQuiet(again)).toBe(true);
    expect(again.nextShadow).toEqual(h.shadow);
    expect(again.nextLinks).toEqual(h.links);
  });

  it('is stable across time zones for a scenario with dates', async () => {
    for (const zone of ['UTC', 'America/Los_Angeles', 'Pacific/Auckland']) {
      vi.stubEnv('TZ', zone);
      const now = new Date(2026, 2, 7, 22, 30, 0); // the evening before a US DST change
      const h = new Harness({
        data: {
          tasks: [
            makeTask({
              id: 't1',
              name: 'a',
              projectId: 'proj-a',
              when: 'upcoming',
              upcomingAt: new Date(2026, 2, 9)
            })
          ],
          projects: structuredClone(projects),
          tags: []
        },
        lists,
        reminders: [
          makeReminder({ id: 'r2', title: 'b', listId: L_A, due: { date: '2026-03-08' } })
        ],
        settings: { enabled: true, outbound: true, pairings },
        now
      });
      await h.run();
      expect(h.adapter.all().find(reminder => reminder.title === 'a')!.due, zone).toEqual({
        date: '2026-03-09'
      });
      const created = h.data.tasks.find(task => task.name === 'b')!;
      expect(created.when, zone).toBe('upcoming');
      expect(localDateString(created.upcomingAt!), zone).toBe('2026-03-08');
      expect(isQuiet(await h.compute()), zone).toBe(true);
    }
  });
});
