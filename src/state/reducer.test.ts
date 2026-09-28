// Covers a few of the business rules from DATA_MODEL.md §3 that are easy to get subtly wrong when
// porting mutations by hand. See `src/state/reducer.ts` for the rules themselves.

import { describe, expect, it } from 'vitest';
import { generateNKeysBetween } from 'fractional-indexing';
import type { Project, Task, ThingsData } from '../models/types';
import { createActions } from './actions';
import { reducer, type Action } from './reducer';
import { resolveDrop } from '../dnd/resolveDrop';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    kind: 'task',
    name: 'A task',
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null,
    ...overrides
  };
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'project-1',
    kind: 'project',
    name: 'A project',
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    tagIds: [],
    ...overrides
  };
}

function dataOf(overrides: Partial<ThingsData> = {}): ThingsData {
  return { tasks: [], projects: [], tags: [], ...overrides };
}

describe('reducer business rules (DATA_MODEL.md §3)', () => {
  it('completing a project completes its active tasks', () => {
    const project = makeProject({ id: 'p1' });
    const activeTask = makeTask({ id: 't1', projectId: 'p1' });
    const alreadyCanceledTask = makeTask({ id: 't2', projectId: 'p1', status: 'canceled' });
    const data = dataOf({ projects: [project], tasks: [activeTask, alreadyCanceledTask] });

    const next = reducer(data, { type: 'MARK_ITEMS_AS', ids: ['p1'], status: 'completed' });

    const nextProject = next.projects.find(p => p.id === 'p1')!;
    const nextActiveTask = next.tasks.find(t => t.id === 't1')!;
    const nextCanceledTask = next.tasks.find(t => t.id === 't2')!;

    expect(nextProject.status).toBe('completed');
    expect(nextActiveTask.status).toBe('completed');
    // Was already canceled/processed before the project completed — untouched (it wasn't "active").
    expect(nextCanceledTask.status).toBe('canceled');
  });

  it('completing a project respects an explicit childrenStatus', () => {
    const project = makeProject({ id: 'p1' });
    const activeTask = makeTask({ id: 't1', projectId: 'p1' });
    const data = dataOf({ projects: [project], tasks: [activeTask] });

    const next = reducer(data, {
      type: 'MARK_ITEMS_AS',
      ids: ['p1'],
      status: 'completed',
      childrenStatus: 'canceled'
    });

    expect(next.tasks[0].status).toBe('canceled');
  });

  it('setItemsWhen on a deleted+completed item restores and reopens it', () => {
    const task = makeTask({
      id: 't1',
      isDeleted: true,
      deletedAt: new Date('2026-01-05T12:00:00Z'),
      status: 'completed',
      processedAt: new Date('2026-01-05T12:00:00Z'),
      when: 'anytime'
    });
    const data = dataOf({ tasks: [task] });

    const next = reducer(data, { type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'today', date: null });
    const nextTask = next.tasks[0];

    expect(nextTask.isDeleted).toBe(false);
    expect(nextTask.status).toBe('new');
    expect(nextTask.when).toBe('today');
  });

  // K5 (DATA_MODEL.md §3.1, KB15): rescheduling reopens a canceled item too, not only a completed one.
  it('setItemsWhen reopens a canceled item, keeping processedAt', () => {
    const processedAt = new Date('2026-01-05T12:00:00Z');
    const task = makeTask({
      id: 't1',
      status: 'canceled',
      processedAt,
      when: 'anytime'
    });
    const data = dataOf({ tasks: [task] });

    const next = reducer(data, { type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'today', date: null });
    const nextTask = next.tasks[0];

    expect(nextTask.status).toBe('new');
    expect(nextTask.processedAt).toEqual(processedAt);
    expect(nextTask.when).toBe('today');
  });

  // K5 (DATA_MODEL.md §3.2, KB15): moveTasksToInbox reopens a processed task the same way.
  it('moveTasksToInbox reopens a completed task, keeping processedAt', () => {
    const processedAt = new Date('2026-01-05T12:00:00Z');
    const task = makeTask({ id: 't1', status: 'completed', processedAt, projectId: 'p1' });
    const data = dataOf({ tasks: [task] });

    const next = reducer(data, { type: 'MOVE_TASKS_TO_INBOX', ids: ['t1'] });
    const nextTask = next.tasks[0];

    expect(nextTask.status).toBe('new');
    expect(nextTask.processedAt).toEqual(processedAt);
    expect(nextTask.isInbox).toBe(true);
    expect(nextTask.projectId).toBeNull();
  });

  it('moveTasksToInbox reopens a canceled task, keeping processedAt', () => {
    const processedAt = new Date('2026-01-05T12:00:00Z');
    const task = makeTask({ id: 't1', status: 'canceled', processedAt });
    const data = dataOf({ tasks: [task] });

    const next = reducer(data, { type: 'MOVE_TASKS_TO_INBOX', ids: ['t1'] });

    expect(next.tasks[0].status).toBe('new');
    expect(next.tasks[0].processedAt).toEqual(processedAt);
  });

  it('setItemsWhen leaves an already-active item alone apart from when/upcomingAt', () => {
    const task = makeTask({ id: 't1', when: 'anytime' });
    const data = dataOf({ tasks: [task] });

    const next = reducer(data, {
      type: 'SET_ITEMS_WHEN',
      ids: ['t1'],
      when: 'upcoming',
      date: new Date('2026-03-01T12:00:00Z')
    });
    const nextTask = next.tasks[0];

    expect(nextTask.when).toBe('upcoming');
    expect(nextTask.upcomingAt).toEqual(new Date('2026-03-01T12:00:00Z'));
    expect(nextTask.status).toBe('new');
    expect(nextTask.isDeleted).toBe(false);
  });

  // K11 (DATA_MODEL.md §3.1, KB12): `upcomingAt` is cleared only by a move to somewhere stricter than
  // Upcoming (Today, Inbox) — Anytime/Someday keep it, and completing/canceling never touches it.
  describe('setItemsWhen / moveTasksToInbox keep or clear upcomingAt per K11', () => {
    const existingDate = new Date('2026-02-14T12:00:00Z');
    const newDate = new Date('2026-03-01T12:00:00Z');

    it('moving to today clears upcomingAt', () => {
      const task = makeTask({ id: 't1', when: 'upcoming', upcomingAt: existingDate });
      const data = dataOf({ tasks: [task] });

      const next = reducer(data, {
        type: 'SET_ITEMS_WHEN',
        ids: ['t1'],
        when: 'today',
        date: null
      });

      expect(next.tasks[0].when).toBe('today');
      expect(next.tasks[0].upcomingAt).toBeNull();
    });

    it('moving to anytime keeps a previously-set upcomingAt', () => {
      const task = makeTask({ id: 't1', when: 'upcoming', upcomingAt: existingDate });
      const data = dataOf({ tasks: [task] });

      const next = reducer(data, {
        type: 'SET_ITEMS_WHEN',
        ids: ['t1'],
        when: 'anytime',
        date: null
      });

      expect(next.tasks[0].when).toBe('anytime');
      expect(next.tasks[0].upcomingAt).toEqual(existingDate);
    });

    it('moving to someday keeps a previously-set upcomingAt', () => {
      const project = makeProject({ id: 'p1', when: 'upcoming', upcomingAt: existingDate });
      const data = dataOf({ projects: [project] });

      const next = reducer(data, {
        type: 'SET_ITEMS_WHEN',
        ids: ['p1'],
        when: 'someday',
        date: null
      });

      expect(next.projects[0].when).toBe('someday');
      expect(next.projects[0].upcomingAt).toEqual(existingDate);
    });

    it('moving to upcoming sets upcomingAt to the given date', () => {
      const task = makeTask({ id: 't1', when: 'anytime', upcomingAt: null });
      const data = dataOf({ tasks: [task] });

      const next = reducer(data, {
        type: 'SET_ITEMS_WHEN',
        ids: ['t1'],
        when: 'upcoming',
        date: newDate
      });

      expect(next.tasks[0].when).toBe('upcoming');
      expect(next.tasks[0].upcomingAt).toEqual(newDate);
    });

    it('moveTasksToInbox clears upcomingAt', () => {
      const task = makeTask({ id: 't1', when: 'anytime', upcomingAt: existingDate });
      const data = dataOf({ tasks: [task] });

      const next = reducer(data, { type: 'MOVE_TASKS_TO_INBOX', ids: ['t1'] });

      expect(next.tasks[0].isInbox).toBe(true);
      expect(next.tasks[0].upcomingAt).toBeNull();
    });

    it('completing an item leaves its kept upcomingAt untouched', () => {
      const task = makeTask({ id: 't1', when: 'anytime', upcomingAt: existingDate });
      const data = dataOf({ tasks: [task] });

      const next = reducer(data, { type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'completed' });

      expect(next.tasks[0].status).toBe('completed');
      expect(next.tasks[0].upcomingAt).toEqual(existingDate);
    });

    it('canceling an item leaves its kept upcomingAt untouched', () => {
      const task = makeTask({ id: 't1', when: 'anytime', upcomingAt: existingDate });
      const data = dataOf({ tasks: [task] });

      const next = reducer(data, { type: 'MARK_ITEMS_AS', ids: ['t1'], status: 'canceled' });

      expect(next.tasks[0].status).toBe('canceled');
      expect(next.tasks[0].upcomingAt).toEqual(existingDate);
    });

    // Round trip: Upcoming -> Anytime (kept, hidden) -> back into Upcoming, where `resolveDrop`'s
    // `pickDate.selectedDate` preselects the kept date (see `src/dnd/resolveDrop.test.ts` for the
    // resolveDrop-level version of this).
    it('round trip: upcoming -> anytime -> resolveDrop preselects the kept date', () => {
      const task = makeTask({ id: 't1', when: 'upcoming', upcomingAt: newDate });
      let data = dataOf({ tasks: [task] });

      data = reducer(data, { type: 'SET_ITEMS_WHEN', ids: ['t1'], when: 'anytime', date: null });
      expect(data.tasks[0].when).toBe('anytime');
      expect(data.tasks[0].upcomingAt).toEqual(newDate);

      const resolution = resolveDrop(
        ['t1'],
        { type: 'upcoming' },
        data,
        new Date('2026-01-01T00:00:00Z')
      );
      expect(resolution).toMatchObject({ kind: 'pickDate', selectedDate: newDate });
    });
  });

  it('DESTROY_DELETED_ITEMS removes tasks of deleted projects, even if the task itself is not deleted', () => {
    const deletedProject = makeProject({ id: 'p1', isDeleted: true });
    const keptProject = makeProject({ id: 'p2', isDeleted: false });
    const taskInDeletedProject = makeTask({ id: 't1', projectId: 'p1', isDeleted: false });
    const deletedTaskNoProject = makeTask({ id: 't2', projectId: null, isDeleted: true });
    const keptTask = makeTask({ id: 't3', projectId: 'p2', isDeleted: false });
    const data = dataOf({
      projects: [deletedProject, keptProject],
      tasks: [taskInDeletedProject, deletedTaskNoProject, keptTask]
    });

    const next = reducer(data, { type: 'DESTROY_DELETED_ITEMS' });

    expect(next.projects.map(p => p.id)).toEqual(['p2']);
    expect(next.tasks.map(t => t.id)).toEqual(['t3']);
  });

  it('createTag dedupes case-insensitively', () => {
    const dispatched: Action[] = [];
    let data = dataOf({ tags: [{ id: 'tag-existing', name: 'Work' }] });
    const dispatch = (action: Action) => {
      dispatched.push(action);
      data = reducer(data, action);
    };
    const actions = createActions(
      dispatch,
      () => data,
      () => 'inbox',
      () => {}
    );

    const id = actions.createTag('  WORK  ');

    expect(id).toBe('tag-existing');
    expect(dispatched).toEqual([]); // No CREATE_TAG dispatched — it reused the existing tag.
    expect(data.tags).toHaveLength(1);
  });

  it('createTag creates a new tag when the name does not match case-insensitively', () => {
    let data = dataOf({ tags: [{ id: 'tag-existing', name: 'Work' }] });
    const dispatch = (action: Action) => {
      data = reducer(data, action);
    };
    const actions = createActions(
      dispatch,
      () => data,
      () => 'inbox',
      () => {}
    );

    const id = actions.createTag('Personal');

    expect(id).not.toBe('tag-existing');
    expect(data.tags.map(tag => tag.name)).toEqual(['Work', 'Personal']);
  });

  it('MERGE_TAG folds fromId into toId and dedupes if both are present', () => {
    const task = makeTask({ id: 't1', tagIds: ['tag-a'] });
    const taskWithBoth = makeTask({ id: 't2', tagIds: ['tag-a', 'tag-b'] });
    const data = dataOf({
      tags: [
        { id: 'tag-a', name: 'work' },
        { id: 'tag-b', name: 'Work' }
      ],
      tasks: [task, taskWithBoth]
    });

    const next = reducer(data, { type: 'MERGE_TAG', fromId: 'tag-a', toId: 'tag-b' });

    expect(next.tags.map(tag => tag.id)).toEqual(['tag-b']);
    expect(next.tasks.find(t => t.id === 't1')!.tagIds).toEqual(['tag-b']);
    // Already had tag-b — merging tag-a in must not create a duplicate.
    expect(next.tasks.find(t => t.id === 't2')!.tagIds).toEqual(['tag-b']);
  });
});

// K5 (VIEWS_SPEC.md §1.3/§1.10, KB16): the board's positioned drop — one action applying both the
// column's schedule/status effect (same as `resolveDrop`/`executeDrop` would) and an `order` key,
// touching only the moved records.
describe('MOVE_TO_COLUMN (K5, KB16)', () => {
  it('inbox: same effect as moveTasksToInbox, including reopening a processed task', () => {
    const processedAt = new Date('2026-01-05T12:00:00Z');
    const moved = makeTask({
      id: 't1',
      projectId: 'p1',
      when: 'anytime',
      status: 'completed',
      processedAt
    });
    const untouched = makeTask({ id: 't2', projectId: 'p1' });
    const data = dataOf({ tasks: [moved, untouched] });

    const next = reducer(data, { type: 'MOVE_TO_COLUMN', ids: ['t1'], column: 'inbox' });
    const nextMoved = next.tasks.find(t => t.id === 't1')!;

    expect(nextMoved).toMatchObject({
      isInbox: true,
      when: 'anytime',
      upcomingAt: null,
      projectId: null,
      status: 'new'
    });
    expect(nextMoved.processedAt).toEqual(processedAt);
    // Only the moved record changed.
    expect(next.tasks.find(t => t.id === 't2')).toEqual(untouched);
  });

  it('today: sets when to today', () => {
    const moved = makeTask({ id: 't1', when: 'someday' });
    const data = dataOf({ tasks: [moved] });

    const next = reducer(data, { type: 'MOVE_TO_COLUMN', ids: ['t1'], column: 'today' });

    expect(next.tasks[0].when).toBe('today');
    expect(next.tasks[0].upcomingAt).toBeNull();
  });

  it('anytime: sets when to anytime, keeping a previously-set upcomingAt (K11)', () => {
    const existingDate = new Date('2026-02-14T12:00:00Z');
    const moved = makeTask({ id: 't1', when: 'upcoming', upcomingAt: existingDate });
    const data = dataOf({ tasks: [moved] });

    const next = reducer(data, { type: 'MOVE_TO_COLUMN', ids: ['t1'], column: 'anytime' });

    expect(next.tasks[0].when).toBe('anytime');
    expect(next.tasks[0].upcomingAt).toEqual(existingDate);
  });

  it('someday: sets when to someday', () => {
    const moved = makeProject({ id: 'p1', when: 'today' });
    const data = dataOf({ projects: [moved] });

    const next = reducer(data, { type: 'MOVE_TO_COLUMN', ids: ['p1'], column: 'someday' });

    expect(next.projects[0].when).toBe('someday');
  });

  it('upcoming: sets when to upcoming and upcomingAt to the given date', () => {
    const moved = makeTask({ id: 't1', when: 'anytime', upcomingAt: null });
    const data = dataOf({ tasks: [moved] });
    const date = new Date('2026-03-01T12:00:00Z');

    const next = reducer(data, { type: 'MOVE_TO_COLUMN', ids: ['t1'], column: 'upcoming', date });

    expect(next.tasks[0].when).toBe('upcoming');
    expect(next.tasks[0].upcomingAt).toEqual(date);
  });

  it('done: marks completed (cascading to a project’s active tasks, like markItemsAs)', () => {
    const project = makeProject({ id: 'p1' });
    const activeTask = makeTask({ id: 't1', projectId: 'p1' });
    const data = dataOf({ projects: [project], tasks: [activeTask] });

    const next = reducer(data, { type: 'MOVE_TO_COLUMN', ids: ['p1'], column: 'done' });

    expect(next.projects[0].status).toBe('completed');
    expect(next.tasks[0].status).toBe('completed');
  });

  it('done ignores position — not reorderable (VIEWS_SPEC.md §1.3)', () => {
    const moved = makeTask({ id: 't1', order: 'm0' });
    const other = makeTask({ id: 't2', order: 'n0' });
    const data = dataOf({ tasks: [moved, other] });

    const next = reducer(data, {
      type: 'MOVE_TO_COLUMN',
      ids: ['t1'],
      column: 'done',
      position: { beforeId: 't2' }
    });

    expect(next.tasks.find(t => t.id === 't1')!.order).toBe('m0');
  });

  describe('position', () => {
    // Real, valid `fractional-indexing` keys — a hand-rolled string like `'z0'`/`'b0'` isn't necessarily
    // one (the library validates its own alphabet/integer-part encoding on every boundary it's given).
    const [keyA, keyB, keyZ, keyZ1] = generateNKeysBetween(null, null, 4);

    it('places the moved item between two neighbours', () => {
      const before = makeTask({ id: 'a', order: keyA, when: 'today' });
      const after = makeTask({ id: 'b', order: keyB, when: 'today' });
      const moved = makeTask({ id: 'm', order: keyZ, when: 'anytime' });
      const data = dataOf({ tasks: [before, moved, after] });

      const next = reducer(data, {
        type: 'MOVE_TO_COLUMN',
        ids: ['m'],
        column: 'today',
        position: { afterId: 'a', beforeId: 'b' }
      });

      const order = next.tasks.find(t => t.id === 'm')!.order;
      expect(order > keyA).toBe(true);
      expect(order < keyB).toBe(true);
    });

    it('places at the top when there is no afterId', () => {
      const first = makeTask({ id: 'a', order: keyB });
      const moved = makeTask({ id: 'm', order: keyZ });
      const data = dataOf({ tasks: [first, moved] });

      const next = reducer(data, {
        type: 'MOVE_TO_COLUMN',
        ids: ['m'],
        column: 'anytime',
        position: { beforeId: 'a' }
      });

      expect(next.tasks.find(t => t.id === 'm')!.order < keyB).toBe(true);
    });

    it('places at the bottom when there is no beforeId', () => {
      const last = makeTask({ id: 'a', order: keyA });
      const moved = makeTask({ id: 'm', order: keyZ });
      const data = dataOf({ tasks: [last, moved] });

      const next = reducer(data, {
        type: 'MOVE_TO_COLUMN',
        ids: ['m'],
        column: 'anytime',
        position: { afterId: 'a' }
      });

      expect(next.tasks.find(t => t.id === 'm')!.order > keyA).toBe(true);
    });

    it('an empty column (no beforeId/afterId) still assigns an order key', () => {
      const moved = makeTask({ id: 'm', order: keyZ });
      const data = dataOf({ tasks: [moved] });

      const next = reducer(data, {
        type: 'MOVE_TO_COLUMN',
        ids: ['m'],
        column: 'anytime',
        position: {}
      });

      expect(typeof next.tasks[0].order).toBe('string');
    });

    it('multiple moved ids keep their relative order', () => {
      const before = makeTask({ id: 'a', order: keyA });
      const after = makeTask({ id: 'b', order: keyB });
      const first = makeTask({ id: 'm1', order: keyZ });
      const second = makeTask({ id: 'm2', order: keyZ1 });
      const data = dataOf({ tasks: [before, first, second, after] });

      const next = reducer(data, {
        type: 'MOVE_TO_COLUMN',
        ids: ['m1', 'm2'],
        column: 'anytime',
        position: { afterId: 'a', beforeId: 'b' }
      });

      const order1 = next.tasks.find(t => t.id === 'm1')!.order;
      const order2 = next.tasks.find(t => t.id === 'm2')!.order;
      expect(keyA < order1).toBe(true);
      expect(order1 < order2).toBe(true);
      expect(order2 < keyB).toBe(true);
    });

    it('one dispatch changes only the moved record’s schedule and order fields', () => {
      const neighbour = makeTask({ id: 'a', order: keyA, when: 'today' });
      const moved = makeTask({ id: 'm', order: keyZ, when: 'anytime' });
      const data = dataOf({ tasks: [neighbour, moved] });

      const next = reducer(data, {
        type: 'MOVE_TO_COLUMN',
        ids: ['m'],
        column: 'today',
        position: { afterId: 'a' }
      });

      expect(next.tasks.find(t => t.id === 'a')).toEqual(neighbour);
      const movedNext = next.tasks.find(t => t.id === 'm')!;
      expect(movedNext.when).toBe('today');
      expect(movedNext.order).not.toBe(keyZ);
    });
  });
});
