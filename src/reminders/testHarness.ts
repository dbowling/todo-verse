// Test support for the reconciler (REMINDERS_SYNC.md §12): fixtures, and a `Harness` that plays the part of
// `bridge.ts` (R6) against a `FakeRemindersAdapter` and an in-memory `ThingsData`. It computes a
// `reconcile()` run from the current state, applies the output in the §8.5 order (adapter writes, then store
// actions through the REAL `reducer`, then links and shadow), and so lets a test check that a run's own output
// leaves nothing more to do. Not imported by app code.

import type { Project, Task, ThingsData } from '../models/types';
import { reducer, type Action } from '../state/reducer';
import { FakeRemindersAdapter } from './adapter/fake';
import { reconcile, type ReconcileOutput, type StoreOp } from './reconcile';
import {
  DEFAULT_SETTINGS,
  type BridgeSettings,
  type Link,
  type ReminderList,
  type ReminderRecord,
  type Shadow
} from './types';

export const NOW = new Date(2026, 9, 4, 10, 0, 0); // 2026-10-04 10:00 local

export function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    kind: 'task',
    name: overrides.id,
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: new Date(2026, 8, 1, 8, 0, 0),
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null,
    ...overrides
  };
}

export function makeProject(overrides: Partial<Project> & { id: string }): Project {
  return {
    kind: 'project',
    name: overrides.id,
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: new Date(2026, 8, 1, 8, 0, 0),
    tagIds: [],
    ...overrides
  };
}

export function makeList(overrides: Partial<ReminderList> & { id: string }): ReminderList {
  return {
    title: overrides.id,
    color: null,
    source: 'iCloud',
    isDefault: false,
    allowsModifications: true,
    ...overrides
  };
}

export function makeReminder(overrides: Partial<ReminderRecord> & { id: string }): ReminderRecord {
  return {
    externalId: `ext-${overrides.id}`,
    listId: 'list-inbox',
    title: overrides.id,
    notes: null,
    url: null,
    priority: 0,
    completed: false,
    completionDate: null,
    due: null,
    hasRecurrence: false,
    created: '2026-09-01T08:00:00.000Z',
    lastModified: '2026-09-01T08:00:00.000Z',
    ...overrides
  };
}

/** Maps the store ops `reconcile()` emits to the reducer's actions and applies them, the way `bridge.ts` will
 * dispatch them. `createTask` is `CREATE_TASK` plus an `UPDATE_TASK` for the rest of the fields (`createdAt`
 * is not patchable through today's actions, so it is not carried over here). */
export function applyStoreOps(data: ThingsData, ops: StoreOp[]): ThingsData {
  const actions: Action[] = [];
  for (const op of ops) {
    switch (op.type) {
      case 'createTask':
        actions.push({
          type: 'CREATE_TASK',
          id: op.task.id,
          order: op.task.order,
          isInbox: op.task.isInbox,
          when: op.task.when,
          projectId: op.task.projectId
        });
        actions.push({
          type: 'UPDATE_TASK',
          id: op.task.id,
          patch: {
            name: op.task.name,
            notes: op.task.notes,
            status: op.task.status,
            upcomingAt: op.task.upcomingAt,
            processedAt: op.task.processedAt
          }
        });
        break;
      case 'updateTask':
        actions.push({ type: 'UPDATE_TASK', id: op.id, patch: op.patch });
        break;
      case 'markItemsAs':
        actions.push({ type: 'MARK_ITEMS_AS', ids: op.ids, status: op.status });
        break;
      case 'setItemsWhen':
        actions.push({ type: 'SET_ITEMS_WHEN', ids: op.ids, when: op.when, date: op.date });
        break;
      case 'moveTasksToProject':
        actions.push({ type: 'MOVE_TASKS_TO_PROJECT', ids: op.ids, projectId: op.projectId });
        break;
      case 'moveTasksToInbox':
        actions.push({ type: 'MOVE_TASKS_TO_INBOX', ids: op.ids });
        break;
      case 'deleteItems':
        actions.push({ type: 'DELETE_ITEMS', ids: op.ids });
        break;
    }
  }
  return actions.reduce(reducer, data);
}

export interface HarnessOptions {
  data?: ThingsData;
  lists?: ReminderList[];
  reminders?: ReminderRecord[];
  settings?: Partial<BridgeSettings>;
  links?: Link[];
  shadow?: Shadow;
  now?: Date;
}

export class Harness {
  data: ThingsData;
  readonly adapter: FakeRemindersAdapter;
  links: Link[];
  shadow: Shadow;
  settings: BridgeSettings;
  now: Date;
  fetchSucceeded = true;

  constructor(options: HarnessOptions = {}) {
    this.data = options.data ?? { tasks: [], projects: [], tags: [] };
    this.now = options.now ?? NOW;
    this.adapter = new FakeRemindersAdapter({
      lists: options.lists ?? [],
      reminders: options.reminders ?? [],
      now: () => this.now
    });
    this.links = options.links ?? [];
    this.shadow = options.shadow ?? {};
    this.settings = { ...DEFAULT_SETTINGS, pairings: [], ...options.settings };
  }

  /** The reconcile run for the current state, without applying it. */
  async compute(overrides: { dryRun?: boolean } = {}): Promise<ReconcileOutput> {
    const lists = await this.adapter.lists();
    const completedAfter = new Date(
      this.now.getTime() - this.settings.completedWindowDays * 86_400_000
    ).toISOString();
    // Every list, so a reminder moved to an unpaired list can be told from a deleted one (reconcile.ts).
    const snapshot = await this.adapter.fetch({
      listIds: lists.map(list => list.id),
      completedAfter
    });
    return reconcile({
      data: this.data,
      snapshot,
      lists,
      links: this.links,
      shadow: this.shadow,
      settings: this.settings,
      now: this.now,
      fetchSucceeded: this.fetchSucceeded,
      dryRun: overrides.dryRun
    });
  }

  /** Computes a run and applies it as `bridge.ts` will (§8.5): adapter writes, then store ops, then the
   * links (completing the ones for created reminders) and the shadow. */
  async run(): Promise<ReconcileOutput> {
    const output = await this.compute();
    const saved = await this.adapter.save(
      output.upserts.map(({ taskId: _taskId, ...rest }) => rest)
    );
    await this.adapter.remove(output.removals);
    const created: Link[] = [];
    output.upserts.forEach((upsert, index) => {
      if (upsert.id !== undefined) return;
      created.push({
        taskId: upsert.taskId,
        reminderId: saved[index].id,
        externalId: saved[index].externalId,
        listId: upsert.listId,
        retired: false
      });
    });
    this.data = applyStoreOps(this.data, output.storeOps);
    this.links = [...output.nextLinks, ...created];
    this.shadow = output.nextShadow;
    return output;
  }

  task(id: string): Task {
    const found = this.data.tasks.find(task => task.id === id);
    if (!found) throw new Error(`No task ${id}`);
    return found;
  }

  /** The (single) task whose name is `name`. */
  taskNamed(name: string): Task {
    const found = this.data.tasks.filter(task => task.name === name);
    if (found.length !== 1)
      throw new Error(`Expected one task named ${name}, found ${found.length}`);
    return found[0];
  }

  dispatch(...actions: Action[]): void {
    this.data = actions.reduce(reducer, this.data);
  }

  link(taskId: string): Link | undefined {
    return this.links.find(link => link.taskId === taskId && !link.retired);
  }
}

/** `true` when a run has nothing to do: no store ops, adapter writes or log lines. */
export function isQuiet(output: ReconcileOutput): boolean {
  return (
    output.storeOps.length === 0 &&
    output.upserts.length === 0 &&
    output.removals.length === 0 &&
    output.log.length === 0
  );
}
