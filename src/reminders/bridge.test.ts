// The bridge end to end (roadmap R6): `FakeRemindersAdapter`, a `MemoryStore` behind the real `linkStore`, and a
// headless store driven by the REAL reducer and `createActions`, with `onLocalChange`'s diff recorded the way
// `ThingsProvider` does. Fake timers drive the scheduler's debounce.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThingsData } from '../models/types';
import { createActions, type ThingsActions } from '../state/actions';
import { diffThingsData, type Change } from '../state/diff';
import { REMOTE_ACTION_TYPES, reducer, type Action } from '../state/reducer';
import { MemoryStore } from '../sync/storage/memory';
import { FakeRemindersAdapter } from './adapter/fake';
import { UnavailableRemindersAdapter } from './adapter/unavailable';
import { createRemindersBridge, type RemindersBridge } from './bridge';
import { createLinkStore, type LinkStore } from './linkStore';
import { NOW, makeList, makeProject, makeReminder, makeTask } from './testHarness';
import type { ReminderList, ReminderRecord } from './types';

const DEFAULT_LIST = 'list-inbox';
const HOME_LIST = 'list-home';

const LISTS: ReminderList[] = [
  makeList({ id: DEFAULT_LIST, title: 'Reminders', isDefault: true }),
  makeList({ id: HOME_LIST, title: 'Home' })
];

/** A headless `ThingsProvider`: the real reducer, the real actions, and the local-change diffs recorded. */
class TestStore {
  data: ThingsData;
  readonly localChanges: Change[] = [];
  readonly actions: ThingsActions;

  constructor(initial: ThingsData = { tasks: [], projects: [], tags: [] }) {
    this.data = initial;
    this.actions = createActions(
      action => this.dispatch(action),
      () => this.data,
      () => 'inbox',
      () => {}
    );
  }

  private dispatch(action: Action): void {
    const previous = this.data;
    const next = reducer(previous, action);
    if (next === previous) return;
    this.data = next;
    if (!REMOTE_ACTION_TYPES.has(action.type)) {
      this.localChanges.push(...diffThingsData(previous, next));
    }
  }

  taskNamed(name: string) {
    const found = this.data.tasks.filter(task => task.name === name);
    if (found.length !== 1)
      throw new Error(`Expected one task named ${name}, found ${found.length}`);
    return found[0];
  }
}

interface Setup {
  bridge: RemindersBridge;
  adapter: FakeRemindersAdapter;
  store: TestStore;
  kv: MemoryStore;
  linkStore: LinkStore;
  /** A second bridge over the same adapter, store and persistence: "the next launch". */
  relaunch(): RemindersBridge;
}

function setup(
  options: {
    reminders?: ReminderRecord[];
    lists?: ReminderList[];
    data?: ThingsData;
    adapter?: FakeRemindersAdapter;
  } = {}
): Setup {
  const adapter =
    options.adapter ??
    new FakeRemindersAdapter({
      lists: options.lists ?? LISTS,
      reminders: options.reminders ?? [],
      now: () => NOW
    });
  const store = new TestStore(options.data);
  const kv = new MemoryStore();
  const linkStore = createLinkStore(kv, 'user1');
  const create = () =>
    createRemindersBridge({
      adapter,
      linkStore,
      getData: () => store.data,
      actions: store.actions,
      now: () => NOW,
      log: () => {},
      addFocusListener: () => () => {}
    });
  const bridge = create();
  return { bridge, adapter, store, kv, linkStore, relaunch: create };
}

/** Connects, pairs the default list with Inbox (the picker's starting point) and starts syncing. */
async function connectAndStart(setupResult: Setup): Promise<void> {
  const { bridge } = setupResult;
  await bridge.load();
  await bridge.connect();
  await bridge.continueToPreview();
  await bridge.start();
}

/** Lets the debounce (500 ms) and any run it starts finish. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(600);
  await vi.advanceTimersByTimeAsync(600);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('connect, choose, preview, start', () => {
  it('walks the first-sync flow and imports reminders into Inbox with their creation date', async () => {
    const s = setup({
      reminders: [
        makeReminder({ id: 'r1', title: 'Call dentist', created: '2026-08-01T07:00:00.000Z' }),
        makeReminder({
          id: 'r2',
          title: 'Buy filters',
          notes: 'The big ones',
          created: '2026-09-15T12:30:00.000Z'
        })
      ]
    });
    const { bridge, store } = s;

    await bridge.load();
    expect(bridge.getState().status).toBe('disconnected');

    await bridge.connect();
    let state = bridge.getState();
    expect(state.status).toBe('choosing');
    expect(state.lists.map(list => list.id)).toEqual([DEFAULT_LIST, HOME_LIST]);
    // The default list is pre-ticked and paired with Inbox (§9.1 step 3).
    expect(state.selections).toEqual([{ listId: DEFAULT_LIST, target: { kind: 'inbox' } }]);

    await bridge.continueToPreview();
    state = bridge.getState();
    expect(state.status).toBe('preview');
    expect(state.preview).toEqual({
      toToverse: { total: 2, inbox: 2, projects: [] },
      toReminders: null, // outbound is off
      duplicates: { count: 0, titles: [] },
      repeating: 0
    });
    // A dry run changes nothing.
    expect(store.data.tasks).toEqual([]);

    await bridge.start();
    state = bridge.getState();
    expect(state.status).toBe('syncing');
    expect(state.todoCount).toBe(2);
    expect(state.listCount).toBe(1);
    expect(state.lastSyncedAt).toBe(NOW.toISOString());
    expect(state.settings.enabled).toBe(true);

    expect(store.data.tasks.map(task => task.name).sort()).toEqual(['Buy filters', 'Call dentist']);
    const dentist = store.taskNamed('Call dentist');
    expect(dentist.isInbox).toBe(true);
    expect(dentist.createdAt.toISOString()).toBe('2026-08-01T07:00:00.000Z');
    expect(store.taskNamed('Buy filters').notes).toBe('The big ones');
    expect(store.taskNamed('Buy filters').createdAt.toISOString()).toBe('2026-09-15T12:30:00.000Z');

    // The import went through a LOCAL action, so the sync engine would send it: a `create` per task.
    const creates = store.localChanges.filter(change => change.op === 'create');
    expect(creates.map(change => change.collection)).toEqual(['tasks', 'tasks']);
    expect(creates[0].fields?.createdAt).toEqual(dentist.createdAt);
  });

  it('creates a project for a list paired as "new project" and previews it by name', async () => {
    const s = setup({
      reminders: [
        makeReminder({ id: 'r1', title: 'Capture', listId: DEFAULT_LIST }),
        makeReminder({ id: 'r2', title: 'Fix the tap', listId: HOME_LIST }),
        makeReminder({ id: 'r3', title: 'Paint the door', listId: HOME_LIST }),
        makeReminder({ id: 'r4', title: 'Weekly review', listId: HOME_LIST, hasRecurrence: true })
      ]
    });
    const { bridge, store } = s;
    await bridge.load();
    await bridge.connect();
    bridge.setSelections([
      { listId: DEFAULT_LIST, target: { kind: 'inbox' } },
      { listId: HOME_LIST, target: { kind: 'newProject' } }
    ]);

    await bridge.continueToPreview();
    expect(bridge.getState().preview).toEqual({
      toToverse: { total: 3, inbox: 1, projects: [{ name: 'Home', count: 2 }] },
      toReminders: null,
      duplicates: { count: 0, titles: [] },
      repeating: 1
    });
    // Previewing creates nothing.
    expect(store.data.projects).toEqual([]);

    await bridge.start();
    expect(store.data.projects.map(project => project.name)).toEqual(['Home']);
    const project = store.data.projects[0];
    expect(store.taskNamed('Fix the tap').projectId).toBe(project.id);
    expect(store.taskNamed('Capture').isInbox).toBe(true);
    expect(bridge.getState().settings.pairings).toEqual([
      { listId: DEFAULT_LIST, listTitle: 'Reminders', target: { kind: 'inbox' } },
      { listId: HOME_LIST, listTitle: 'Home', target: { kind: 'project', projectId: project.id } }
    ]);
    expect(bridge.getState().repeatingCount).toBe(1);
    // The new project is a local create too.
    expect(
      store.localChanges.some(change => change.collection === 'projects' && change.op === 'create')
    ).toBe(true);
  });

  it('reads every list, not only the paired ones, completed ones back to the window', async () => {
    const s = setup({ reminders: [makeReminder({ id: 'r1', title: 'x' })] });
    const fetch = vi.spyOn(s.adapter, 'fetch');
    await connectAndStart(s);

    const query = fetch.mock.calls.at(-1)![0];
    expect(query.listIds).toEqual([DEFAULT_LIST, HOME_LIST]);
    expect(query.completedAfter).toBe(new Date(NOW.getTime() - 30 * 86_400_000).toISOString());
  });

  it('previews twins as linked, not duplicated', async () => {
    const s = setup({
      reminders: [makeReminder({ id: 'r1', title: 'Renew passport' })],
      data: {
        tasks: [makeTask({ id: 'abcde12345fghij', name: 'Renew passport', isInbox: true })],
        projects: [],
        tags: []
      }
    });
    await s.bridge.load();
    await s.bridge.connect();
    await s.bridge.continueToPreview();

    expect(s.bridge.getState().preview?.duplicates).toEqual({
      count: 1,
      titles: ['Renew passport']
    });
    expect(s.bridge.getState().preview?.toToverse.total).toBe(0);
  });

  it('changeLists returns to the picker with the saved pairings ticked', async () => {
    const s = setup();
    await connectAndStart(s);

    await s.bridge.changeLists();

    const state = s.bridge.getState();
    expect(state.status).toBe('choosing');
    expect(state.selections).toEqual([{ listId: DEFAULT_LIST, target: { kind: 'inbox' } }]);
  });
});

describe('living with it', () => {
  it('imports a Reminders change within one debounce', async () => {
    const s = setup();
    await connectAndStart(s);
    expect(s.store.data.tasks).toHaveLength(0);

    s.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'siri', title: 'Hey Siri: call the dentist' }));
    });
    await vi.advanceTimersByTimeAsync(499);
    expect(s.store.data.tasks).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.store.data.tasks.map(task => task.name)).toEqual(['Hey Siri: call the dentist']);
    expect(s.store.data.tasks[0].isInbox).toBe(true);
    expect(s.bridge.getState().todoCount).toBe(1);
  });

  it('writes completions from Reminders to Toverse', async () => {
    const s = setup({ reminders: [makeReminder({ id: 'r1', title: 'Pay rent' })] });
    await connectAndStart(s);

    s.adapter.simulateExternalChange(draft => {
      const reminder = draft.reminders[0];
      reminder.completed = true;
      reminder.completionDate = '2026-10-04T08:00:00.000Z';
    });
    await settle();

    expect(s.store.taskNamed('Pay rent').status).toBe('completed');
    expect(s.bridge.getState().log.some(line => line.message.includes('Pay rent'))).toBe(true);
  });

  it('keeps a Toverse change pending while outbound is off, and sends it once outbound is on', async () => {
    const s = setup({ reminders: [makeReminder({ id: 'r1', title: 'Call dentist' })] });
    await connectAndStart(s);
    const task = s.store.taskNamed('Call dentist');

    s.store.actions.setItemName(task.id, 'Call the dentist');
    s.bridge.dataChanged();
    await settle();
    expect(s.adapter.getReminder('r1')?.title).toBe('Call dentist');

    await s.bridge.updateSettings({ outbound: true });
    expect(s.adapter.getReminder('r1')?.title).toBe('Call the dentist');
    // And it stays quiet afterwards.
    const save = vi.spyOn(s.adapter, 'save');
    await settle();
    expect(save).not.toHaveBeenCalled();
  });

  it('sends a new Toverse to-do to Reminders with outbound on, and records who made the reminder', async () => {
    const s = setup();
    await connectAndStart(s);
    await s.bridge.updateSettings({ outbound: true });

    const id = s.store.actions.createTask();
    s.store.actions.setItemName(id, 'Water the plants');
    s.bridge.dataChanged();
    await settle();

    const created = s.adapter.all().filter(reminder => reminder.title === 'Water the plants');
    expect(created).toHaveLength(1);
    expect(created[0].listId).toBe(DEFAULT_LIST);
    const links = await s.linkStore.loadLinks();
    expect(links).toEqual([
      expect.objectContaining({
        taskId: id,
        reminderId: created[0].id,
        retired: false,
        origin: 'toverse'
      })
    ]);
  });

  it('persists a new reminder’s link before the task exists in the store', async () => {
    const s = setup({ reminders: [makeReminder({ id: 'siri', title: 'Call the dentist' })] });
    await s.bridge.load();
    await s.bridge.connect();
    await s.bridge.continueToPreview();

    const saveLinks = vi.spyOn(s.linkStore, 'saveLinks');
    const tasksWhenLinksSaved: number[] = [];
    saveLinks.mockImplementation(async links => {
      tasksWhenLinksSaved.push(s.store.data.tasks.length);
      // Call through to the real thing.
      await createLinkStore(s.kv, 'user1').saveLinks(links);
    });
    const addTask = vi.spyOn(s.store.actions, 'addTask');

    await s.bridge.start();

    expect(addTask).toHaveBeenCalledTimes(1);
    expect(saveLinks).toHaveBeenCalled();
    // The first run's links were written while the store was still empty, and before `addTask`.
    expect(tasksWhenLinksSaved[0]).toBe(0);
    expect(saveLinks.mock.invocationCallOrder[0]).toBeLessThan(addTask.mock.invocationCallOrder[0]);
    const stored = await s.linkStore.loadLinks();
    expect(stored).toEqual([
      expect.objectContaining({ reminderId: 'siri', origin: 'reminders', retired: false })
    ]);
  });

  it('two consecutive launches produce zero writes', async () => {
    const s = setup({
      reminders: [
        makeReminder({ id: 'r1', title: 'One' }),
        makeReminder({ id: 'r2', title: 'Two', due: { date: '2026-10-10' } })
      ]
    });
    await connectAndStart(s);
    await s.bridge.updateSettings({ outbound: true });
    await settle();
    s.bridge.dispose();

    const save = vi.spyOn(s.adapter, 'save');
    const remove = vi.spyOn(s.adapter, 'remove');
    const before = s.store.localChanges.length;

    for (let launch = 0; launch < 2; launch += 1) {
      const next = s.relaunch();
      await next.load();
      expect(next.getState().status).toBe('syncing');
      await next.whenIdle();
      await vi.advanceTimersByTimeAsync(600);
      next.dispose();
    }

    expect(save).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(s.store.localChanges).toHaveLength(before);
    expect(s.store.data.tasks).toHaveLength(2);
  });

  it('catches up on a launch with what happened while the app was closed', async () => {
    const s = setup({ reminders: [makeReminder({ id: 'r1', title: 'Old' })] });
    await connectAndStart(s);
    s.bridge.dispose();

    s.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'r2', title: 'While closed' }));
    });
    const next = s.relaunch();
    await next.load();
    await next.whenIdle();

    expect(s.store.taskNamed('While closed').isInbox).toBe(true);
  });

  it('syncNow runs at once and updates lastSyncedAt', async () => {
    const s = setup();
    await connectAndStart(s);
    s.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'r1', title: 'Fresh' }));
    });

    await s.bridge.syncNow();

    expect(s.store.taskNamed('Fresh')).toBeDefined();
  });

  it('exposes a run in flight as `syncing`', async () => {
    const s = setup();
    await connectAndStart(s);
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => (release = resolve));
    const lists = s.adapter.lists.bind(s.adapter);
    vi.spyOn(s.adapter, 'lists').mockImplementation(async () => {
      await gate;
      return lists();
    });

    const run = s.bridge.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.bridge.getState().syncing).toBe(true);

    release();
    await run;
    expect(s.bridge.getState().syncing).toBe(false);
  });

  it('notifies subscribers and stops after unsubscribe', async () => {
    const s = setup();
    const listener = vi.fn();
    const unsubscribe = s.bridge.subscribe(listener);
    await s.bridge.load();
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    listener.mockClear();
    await s.bridge.connect();
    expect(listener).not.toHaveBeenCalled();
  });

  it('exposes which tasks are linked, and the reminder for a task', async () => {
    const s = setup({ reminders: [makeReminder({ id: 'r1', title: 'Linked' })] });
    await connectAndStart(s);
    const task = s.store.taskNamed('Linked');
    const unlinked = s.store.actions.createTask();

    expect(s.bridge.getState().linkedTaskIds.has(task.id)).toBe(true);
    expect(s.bridge.getState().linkedTaskIds.has(unlinked)).toBe(false);
    expect(s.bridge.reminderIdForTask(task.id)).toBe('r1');
    expect(s.bridge.reminderIdForTask(unlinked)).toBeUndefined();

    await s.bridge.openReminder('r1');
    expect(s.adapter.openedIds).toEqual(['r1']);
  });
});

describe('write failures', () => {
  it('a failed save keeps the shadow and sets saveError, then the next run retries', async () => {
    const s = setup();
    await connectAndStart(s);
    await s.bridge.updateSettings({ outbound: true });

    const id = s.store.actions.createTask();
    s.store.actions.setItemName(id, 'Will fail once');
    const save = vi.spyOn(s.adapter, 'save').mockRejectedValueOnce(new Error('EventKit is busy'));

    await s.bridge.syncNow();

    expect(save).toHaveBeenCalledTimes(1);
    expect(s.bridge.getState().saveError).toEqual({ count: 1, message: 'EventKit is busy' });
    expect(await s.linkStore.loadShadow()).not.toHaveProperty(id);
    expect(await s.linkStore.loadLinks()).toEqual([]);
    expect(s.adapter.all()).toEqual([]);
    // The activity log doesn't claim the reminder was created.
    expect(s.bridge.getState().log.some(line => line.message.includes('Will fail once'))).toBe(
      false
    );

    await s.bridge.syncNow();

    expect(s.bridge.getState().saveError).toBeNull();
    expect(s.adapter.all().map(reminder => reminder.title)).toEqual(['Will fail once']);
    expect(await s.linkStore.loadShadow()).toHaveProperty(id);
  });

  it('a failed update leaves the old shadow entry so the edit still reads as pending', async () => {
    const s = setup({ reminders: [makeReminder({ id: 'r1', title: 'Before' })] });
    await connectAndStart(s);
    await s.bridge.updateSettings({ outbound: true });
    const task = s.store.taskNamed('Before');
    const shadowBefore = (await s.linkStore.loadShadow())[task.id];
    expect(shadowBefore.name).toBe('Before');

    s.store.actions.setItemName(task.id, 'After');
    vi.spyOn(s.adapter, 'save').mockRejectedValueOnce(new Error('nope'));
    await s.bridge.syncNow();

    expect((await s.linkStore.loadShadow())[task.id].name).toBe('Before');
    expect(s.adapter.getReminder('r1')?.title).toBe('Before');

    await s.bridge.syncNow();
    expect(s.adapter.getReminder('r1')?.title).toBe('After');
    expect((await s.linkStore.loadShadow())[task.id].name).toBe('After');
  });

  it('logs an error line after three failures in a row, once', async () => {
    const s = setup();
    await connectAndStart(s);
    await s.bridge.updateSettings({ outbound: true });
    const id = s.store.actions.createTask();
    s.store.actions.setItemName(id, 'Stubborn');
    vi.spyOn(s.adapter, 'save').mockRejectedValue(new Error('still down'));

    await s.bridge.syncNow();
    await s.bridge.syncNow();
    expect(s.bridge.getState().log.filter(line => line.kind === 'error')).toEqual([]);

    await s.bridge.syncNow();
    const errors = s.bridge.getState().log.filter(line => line.kind === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('after 3 tries');
    expect(errors[0].message).toContain('still down');

    await s.bridge.syncNow();
    expect(s.bridge.getState().log.filter(line => line.kind === 'error')).toHaveLength(1);
  });

  it('a failed fetch is not read as deletions, and is logged', async () => {
    const s = setup({ reminders: [makeReminder({ id: 'r1', title: 'Keep me' })] });
    await connectAndStart(s);
    await s.bridge.updateSettings({ outbound: true });
    vi.spyOn(s.adapter, 'fetch').mockRejectedValueOnce(new Error('store unavailable'));
    const lastSyncedAt = s.bridge.getState().lastSyncedAt;
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));

    await s.bridge.syncNow();

    expect(s.store.taskNamed('Keep me').isDeleted).toBe(false);
    expect(s.bridge.getState().lastSyncedAt).toBe(lastSyncedAt);
    expect(s.bridge.getState().log[0].message).toContain('store unavailable');
  });
});

describe('disconnect', () => {
  async function withOneOfEach() {
    const s = setup({ reminders: [makeReminder({ id: 'theirs', title: 'From Siri' })] });
    await connectAndStart(s);
    await s.bridge.updateSettings({ outbound: true });
    const id = s.store.actions.createTask();
    s.store.actions.setItemName(id, 'From Toverse');
    s.bridge.dataChanged();
    await settle();
    expect(
      s.adapter
        .all()
        .map(reminder => reminder.title)
        .sort()
    ).toEqual(['From Siri', 'From Toverse']);
    return s;
  }

  it('without keeping reminders removes only the ones the bridge created, and keeps every to-do', async () => {
    const s = await withOneOfEach();

    await s.bridge.disconnect(false);

    expect(s.adapter.all().map(reminder => reminder.title)).toEqual(['From Siri']);
    expect(s.store.data.tasks.map(task => task.name).sort()).toEqual(['From Siri', 'From Toverse']);
    expect(await s.kv.keys('toverse.reminders.')).toEqual([]);
    const state = s.bridge.getState();
    expect(state.status).toBe('disconnected');
    expect(state.settings.enabled).toBe(false);
    expect(state.todoCount).toBe(0);
    expect(state.log).toEqual([]);
  });

  it('keeping reminders leaves them all', async () => {
    const s = await withOneOfEach();

    await s.bridge.disconnect(true);

    expect(s.adapter.all()).toHaveLength(2);
    expect(s.store.data.tasks).toHaveLength(2);
    expect(await s.kv.keys('toverse.reminders.')).toEqual([]);
    expect(s.bridge.getState().status).toBe('disconnected');
  });

  it('stops syncing: a later Reminders change is not imported', async () => {
    const s = await withOneOfEach();
    await s.bridge.disconnect(true);

    s.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'late', title: 'Too late' }));
    });
    await settle();

    expect(s.store.data.tasks.some(task => task.name === 'Too late')).toBe(false);
  });

  it('keeps everything when removing the reminders fails, so it can be retried', async () => {
    const s = await withOneOfEach();
    vi.spyOn(s.adapter, 'remove').mockRejectedValueOnce(new Error('nope'));

    await s.bridge.disconnect(false);

    expect(s.bridge.getState().settings.enabled).toBe(true);
    expect(await s.kv.keys('toverse.reminders.')).not.toEqual([]);
    expect(s.bridge.getState().saveError?.message).toBe('nope');

    await s.bridge.disconnect(false);
    expect(s.bridge.getState().status).toBe('disconnected');
    expect(s.adapter.all().map(reminder => reminder.title)).toEqual(['From Siri']);
  });
});

describe('pause and resume', () => {
  it('pause stops runs, resume catches up', async () => {
    const s = setup();
    await connectAndStart(s);

    await s.bridge.pause();
    expect(s.bridge.getState().status).toBe('paused');
    s.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'r1', title: 'While paused' }));
    });
    await settle();
    await s.bridge.syncNow();
    expect(s.store.data.tasks).toHaveLength(0);

    await s.bridge.resume();
    expect(s.bridge.getState().status).toBe('syncing');
    expect(s.store.taskNamed('While paused')).toBeDefined();
  });

  it('a pause survives a relaunch', async () => {
    const s = setup();
    await connectAndStart(s);
    await s.bridge.pause();
    s.bridge.dispose();

    const next = s.relaunch();
    await next.load();

    expect(next.getState().status).toBe('paused');
    s.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'r1', title: 'Still paused' }));
    });
    await settle();
    expect(s.store.data.tasks).toHaveLength(0);
  });
});

describe('authorization', () => {
  it('goes revoked when access is lost and comes alive again when it returns', async () => {
    const s = setup();
    await connectAndStart(s);
    expect(s.bridge.getState().status).toBe('syncing');

    s.adapter.setStatus('denied');
    expect(s.bridge.getState().status).toBe('revoked');
    // Links and settings are kept.
    expect(s.bridge.getState().settings.enabled).toBe(true);

    s.adapter.setStatus('fullAccess');
    expect(s.bridge.getState().status).toBe('syncing');
    s.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'r1', title: 'Back again' }));
    });
    await vi.advanceTimersByTimeAsync(0);
    await settle();
    expect(s.store.taskNamed('Back again')).toBeDefined();
  });

  it('starts revoked on launch when access was turned off while the app was closed', async () => {
    const s = setup();
    await connectAndStart(s);
    s.bridge.dispose();
    s.adapter.setStatus('denied');

    const next = s.relaunch();
    await next.load();

    expect(next.getState().status).toBe('revoked');
  });

  it('shows denied, then the picker once access is granted in System Settings', async () => {
    const adapter = new FakeRemindersAdapter({
      status: 'notDetermined',
      requestAccessOutcome: 'denied',
      lists: LISTS,
      now: () => NOW
    });
    const s = setup({ adapter });
    await s.bridge.load();
    expect(s.bridge.getState().status).toBe('disconnected');

    await s.bridge.connect();
    expect(s.bridge.getState().status).toBe('denied');

    await s.bridge.openPrivacySettings();
    expect(adapter.openedPrivacySettings).toBe(1);

    adapter.setStatus('fullAccess');
    await vi.advanceTimersByTimeAsync(0);
    expect(s.bridge.getState().status).toBe('choosing');
  });

  it('shows restricted', async () => {
    const adapter = new FakeRemindersAdapter({ status: 'restricted', lists: LISTS });
    const s = setup({ adapter });
    await s.bridge.load();
    expect(s.bridge.getState().status).toBe('restricted');
  });

  it('is unsupported where the adapter is unavailable', async () => {
    const kv = new MemoryStore();
    const store = new TestStore();
    const bridge = createRemindersBridge({
      adapter: new UnavailableRemindersAdapter('Available in the Mac app on macOS 14 or later'),
      linkStore: createLinkStore(kv, 'local'),
      getData: () => store.data,
      actions: store.actions,
      log: () => {},
      addFocusListener: () => () => {}
    });

    expect(bridge.getState().status).toBe('loading');
    await bridge.load();

    expect(bridge.getState().status).toBe('unsupported');
    expect(bridge.getState().unavailableReason).toBe(
      'Available in the Mac app on macOS 14 or later'
    );
  });
});

describe('scheduling', () => {
  it('holds runs while the sync engine applies a full resync, then catches up', async () => {
    const s = setup();
    await connectAndStart(s);

    s.bridge.setHold(true);
    s.adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'r1', title: 'During resync' }));
    });
    await settle();
    expect(s.store.data.tasks).toHaveLength(0);

    s.bridge.setHold(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.store.taskNamed('During resync')).toBeDefined();
  });

  /** A bridge whose adapter never delivers a change event: a lost notification. */
  async function silentSetup(addFocusListener: (callback: () => void) => () => void) {
    const adapter = new FakeRemindersAdapter({ lists: LISTS, now: () => NOW });
    vi.spyOn(adapter, 'onChanged').mockReturnValue(() => {});
    const store = new TestStore();
    const bridge = createRemindersBridge({
      adapter,
      linkStore: createLinkStore(new MemoryStore(), 'user1'),
      getData: () => store.data,
      actions: store.actions,
      now: () => NOW,
      log: () => {},
      addFocusListener
    });
    await bridge.load();
    await bridge.connect();
    await bridge.continueToPreview();
    await bridge.start();
    adapter.simulateExternalChange(draft => {
      draft.reminders.push(makeReminder({ id: 'quiet', title: 'Quiet arrival' }));
    });
    return { adapter, store, bridge };
  }

  it('catches a lost change notification on the 15-minute interval', async () => {
    const { store, bridge } = await silentSetup(() => () => {});

    await vi.advanceTimersByTimeAsync(15 * 60_000 - 1000);
    expect(store.data.tasks).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1000);
    expect(store.data.tasks.map(task => task.name)).toEqual(['Quiet arrival']);
    bridge.dispose();
  });

  it('catches a lost change notification when the window comes back to the front', async () => {
    let focus: () => void = () => {};
    const { store, bridge } = await silentSetup(callback => {
      focus = callback;
      return () => {};
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.data.tasks).toHaveLength(0);

    focus();
    await vi.advanceTimersByTimeAsync(0);

    expect(store.data.tasks.map(task => task.name)).toEqual(['Quiet arrival']);
    bridge.dispose();
  });
});

describe('pairings that vanish', () => {
  it('drops the pairing for a list deleted in Reminders and logs it, keeping the to-dos', async () => {
    const s = setup({
      reminders: [
        makeReminder({ id: 'r1', title: 'In inbox' }),
        makeReminder({ id: 'r2', title: 'In home', listId: HOME_LIST })
      ]
    });
    await s.bridge.load();
    await s.bridge.connect();
    s.bridge.setSelections([
      { listId: DEFAULT_LIST, target: { kind: 'inbox' } },
      { listId: HOME_LIST, target: { kind: 'newProject' } }
    ]);
    await s.bridge.continueToPreview();
    await s.bridge.start();
    expect(s.bridge.getState().listCount).toBe(2);

    s.adapter.simulateExternalChange(draft => {
      draft.lists.splice(
        draft.lists.findIndex(list => list.id === HOME_LIST),
        1
      );
      draft.reminders.splice(
        draft.reminders.findIndex(reminder => reminder.id === 'r2'),
        1
      );
    });
    await settle();

    const state = s.bridge.getState();
    expect(state.settings.pairings.map(pairing => pairing.listId)).toEqual([DEFAULT_LIST]);
    expect(state.log.some(line => line.kind === 'unlink' && line.message.includes('Home'))).toBe(
      true
    );
    expect(s.store.taskNamed('In home').isDeleted).toBe(false);
    expect(s.store.data.projects.map(project => project.name)).toEqual(['Home']);
  });
});

describe('project targets', () => {
  it('imports into an existing project', async () => {
    const project = makeProject({ id: 'abcde12345fghij', name: 'House' });
    const s = setup({
      reminders: [makeReminder({ id: 'r1', title: 'Fix the tap', listId: HOME_LIST })],
      data: { tasks: [], projects: [project], tags: [] }
    });
    await s.bridge.load();
    await s.bridge.connect();
    s.bridge.setSelections([
      { listId: HOME_LIST, target: { kind: 'project', projectId: project.id } }
    ]);

    await s.bridge.continueToPreview();
    expect(s.bridge.getState().preview?.toToverse.projects).toEqual([{ name: 'House', count: 1 }]);
    await s.bridge.start();

    expect(s.store.taskNamed('Fix the tap').projectId).toBe(project.id);
    expect(s.store.data.projects).toHaveLength(1);
  });
});
