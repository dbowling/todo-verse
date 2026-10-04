// Covers a few of the business rules from DATA_MODEL.md §3 that are easy to get subtly wrong when
// porting mutations by hand. See `src/state/reducer.ts` for the rules themselves.

import { describe, expect, it } from 'vitest';
import { generateNKeysBetween } from 'fractional-indexing';
import type { Project, Task, ThingsData } from '../models/types';
import { createActions } from './actions';
import { REMOTE_ACTION_TYPES, reducer, type Action } from './reducer';
import { resolveDrop } from '../dnd/resolveDrop';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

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
    importance: null,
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
    importance: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    tagIds: [],
    areaOrder: {},
    ...overrides
  };
}

function dataOf(overrides: Partial<ThingsData> = {}): ThingsData {
  return { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS, ...overrides };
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
    let data = dataOf({
      tags: [{ id: 'tag-existing', name: 'Work', isArea: false, areaOrder: null }]
    });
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
    let data = dataOf({
      tags: [{ id: 'tag-existing', name: 'Work', isArea: false, areaOrder: null }]
    });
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
        { id: 'tag-a', name: 'work', isArea: false, areaOrder: null },
        { id: 'tag-b', name: 'Work', isArea: false, areaOrder: null }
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

// AF7 (AREAS_AND_OKRS §3.6 "Tag merge"): the merge moves each project's per-area key to the survivor, and the
// survivor is an area if either tag was.
describe('MERGE_TAG: areas (AF7)', () => {
  const area = (id: string, areaOrder: string | null) => ({
    id,
    name: 'Work',
    isArea: areaOrder !== null,
    areaOrder
  });

  it('moves areaOrder keys from the loser to the survivor, keeping the survivor key when both exist', () => {
    const data = dataOf({
      tags: [area('tag-a', 'a0'), area('tag-b', 'a1')],
      projects: [
        makeProject({ id: 'p1', areaOrder: { 'tag-a': 'a3', other: 'a1' } }),
        makeProject({ id: 'p2', areaOrder: { 'tag-a': 'a4', 'tag-b': 'a9' } }),
        makeProject({ id: 'p3', areaOrder: {} })
      ]
    });
    const next = reducer(data, { type: 'MERGE_TAG', fromId: 'tag-a', toId: 'tag-b' });
    expect(next.projects.map(p => p.areaOrder)).toEqual([
      { other: 'a1', 'tag-b': 'a3' },
      { 'tag-b': 'a9' },
      {}
    ]);
  });

  it('a survivor that was not an area becomes one and takes the loser areaOrder', () => {
    const data = dataOf({ tags: [area('tag-a', 'a2'), area('tag-b', null)] });
    const next = reducer(data, { type: 'MERGE_TAG', fromId: 'tag-a', toId: 'tag-b' });
    expect(next.tags).toEqual([{ id: 'tag-b', name: 'Work', isArea: true, areaOrder: 'a2' }]);
  });

  it('an area survivor keeps its own areaOrder, and a plain loser changes nothing about it', () => {
    const both = reducer(dataOf({ tags: [area('tag-a', 'a2'), area('tag-b', 'a5')] }), {
      type: 'MERGE_TAG',
      fromId: 'tag-a',
      toId: 'tag-b'
    });
    expect(both.tags).toEqual([{ id: 'tag-b', name: 'Work', isArea: true, areaOrder: 'a5' }]);

    const plainLoser = reducer(dataOf({ tags: [area('tag-a', null), area('tag-b', 'a5')] }), {
      type: 'MERGE_TAG',
      fromId: 'tag-a',
      toId: 'tag-b'
    });
    expect(plainLoser.tags[0]).toMatchObject({ isArea: true, areaOrder: 'a5' });
  });

  it('a survivor not in the store yet is left to the server record: keys still move, nothing is invented', () => {
    const data = dataOf({
      tags: [area('tag-a', 'a2')],
      projects: [makeProject({ id: 'p1', areaOrder: { 'tag-a': 'a3' } })]
    });
    const next = reducer(data, { type: 'MERGE_TAG', fromId: 'tag-a', toId: 'tag-b' });
    expect(next.tags).toEqual([]);
    expect(next.projects[0].areaOrder).toEqual({ 'tag-b': 'a3' });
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

// E4 (DATA_MODEL.md §3.1/§3.2, VIEWS_SPEC.md §2.2/§2.5): importance and commitments.
describe('importance actions (E4)', () => {
  const day = new Date(2026, 5, 20);
  const other = new Date(2026, 6, 4);

  describe('setImportance', () => {
    it('sets every listed task and project, and only those', () => {
      const data = dataOf({
        tasks: [makeTask({ id: 't1' }), makeTask({ id: 't2' }), makeTask({ id: 't3' })],
        projects: [makeProject({ id: 'p1' })]
      });
      const next = reducer(data, {
        type: 'SET_ITEMS_IMPORTANCE',
        ids: ['t1', 'p1'],
        importance: 'important'
      });
      expect(next.tasks.map(t => t.importance)).toEqual(['important', null, null]);
      expect(next.projects[0].importance).toBe('important');
    });

    it('null is a value — it puts an item back to undecided (EM3), not "no change"', () => {
      const data = dataOf({ tasks: [makeTask({ id: 't1', importance: 'notImportant' })] });
      const next = reducer(data, { type: 'SET_ITEMS_IMPORTANCE', ids: ['t1'], importance: null });
      expect(next.tasks[0].importance).toBeNull();
    });

    it('does not touch the deadline, and ignores unknown ids', () => {
      const data = dataOf({ tasks: [makeTask({ id: 't1', deadline: day })] });
      const next = reducer(data, {
        type: 'SET_ITEMS_IMPORTANCE',
        ids: ['t1', 'nope'],
        importance: 'committed'
      });
      expect(next.tasks[0].deadline).toEqual(day);
      expect(next.tasks[0].importance).toBe('committed');
    });
  });

  describe('commit', () => {
    it('commits items that have a deadline', () => {
      const data = dataOf({
        tasks: [makeTask({ id: 't1', deadline: day })],
        projects: [makeProject({ id: 'p1', deadline: day })]
      });
      const next = reducer(data, { type: 'COMMIT_ITEMS', ids: ['t1', 'p1'] });
      expect(next.tasks[0].importance).toBe('committed');
      expect(next.projects[0].importance).toBe('committed');
      expect(next.tasks[0].deadline).toEqual(day);
    });

    it('refuses an item without a deadline: the state is returned unchanged', () => {
      const data = dataOf({
        tasks: [makeTask({ id: 't1', importance: 'important' })],
        projects: [makeProject({ id: 'p1' })]
      });
      expect(reducer(data, { type: 'COMMIT_ITEMS', ids: ['t1', 'p1'] })).toBe(data);
    });

    it('refuses only the items without a deadline when the batch is mixed', () => {
      const data = dataOf({
        tasks: [makeTask({ id: 'with', deadline: day }), makeTask({ id: 'without' })]
      });
      const next = reducer(data, { type: 'COMMIT_ITEMS', ids: ['with', 'without'] });
      expect(next.tasks.find(t => t.id === 'with')!.importance).toBe('committed');
      expect(next.tasks.find(t => t.id === 'without')).toBe(data.tasks[1]);
    });

    it('with a deadline, sets importance and the missing deadline in one step', () => {
      const data = dataOf({
        tasks: [makeTask({ id: 't1' })],
        projects: [makeProject({ id: 'p1' })]
      });
      const next = reducer(data, { type: 'COMMIT_ITEMS', ids: ['t1', 'p1'], deadline: day });
      expect(next.tasks[0]).toMatchObject({ importance: 'committed', deadline: day });
      expect(next.projects[0]).toMatchObject({ importance: 'committed', deadline: day });
    });

    it('a passed deadline fills in a missing one but never replaces an existing one', () => {
      const data = dataOf({
        tasks: [makeTask({ id: 'has', deadline: other }), makeTask({ id: 'lacks' })]
      });
      const next = reducer(data, { type: 'COMMIT_ITEMS', ids: ['has', 'lacks'], deadline: day });
      expect(next.tasks.find(t => t.id === 'has')!.deadline).toEqual(other);
      expect(next.tasks.find(t => t.id === 'lacks')!.deadline).toEqual(day);
    });

    it('writes one record per item: the untouched ones keep their identity', () => {
      const data = dataOf({
        tasks: [makeTask({ id: 't1', deadline: day }), makeTask({ id: 't2', deadline: day })]
      });
      const next = reducer(data, { type: 'COMMIT_ITEMS', ids: ['t1'] });
      expect(next.tasks[0]).not.toBe(data.tasks[0]);
      expect(next.tasks[1]).toBe(data.tasks[1]);
    });
  });

  describe('uncommit', () => {
    const committed = () =>
      dataOf({
        tasks: [makeTask({ id: 't1', importance: 'committed', deadline: day })],
        projects: [makeProject({ id: 'p1', importance: 'committed', deadline: day })]
      });

    it('keeps the deadline: importance becomes important', () => {
      const next = reducer(committed(), {
        type: 'UNCOMMIT_ITEMS',
        ids: ['t1', 'p1'],
        removeDeadline: false
      });
      expect(next.tasks[0]).toMatchObject({ importance: 'important', deadline: day });
      expect(next.projects[0]).toMatchObject({ importance: 'important', deadline: day });
    });

    it('removes the deadline in the same step when asked', () => {
      const next = reducer(committed(), {
        type: 'UNCOMMIT_ITEMS',
        ids: ['t1', 'p1'],
        removeDeadline: true
      });
      expect(next.tasks[0]).toMatchObject({ importance: 'important', deadline: null });
      expect(next.projects[0]).toMatchObject({ importance: 'important', deadline: null });
    });

    it('leaves items that are not committed alone (an undecided item is not promoted)', () => {
      const data = dataOf({
        tasks: [
          makeTask({ id: 'n', importance: null, deadline: day }),
          makeTask({ id: 'i', importance: 'important', deadline: day })
        ]
      });
      expect(reducer(data, { type: 'UNCOMMIT_ITEMS', ids: ['n', 'i'], removeDeadline: true })).toBe(
        data
      );
    });

    it('writes one record per item', () => {
      const data = dataOf({
        tasks: [
          makeTask({ id: 't1', importance: 'committed', deadline: day }),
          makeTask({ id: 't2', importance: 'committed', deadline: day })
        ]
      });
      const next = reducer(data, { type: 'UNCOMMIT_ITEMS', ids: ['t1'], removeDeadline: true });
      expect(next.tasks[1]).toBe(data.tasks[1]);
    });
  });

  it('the bound actions dispatch the matching reducer actions', () => {
    const dispatched: Action[] = [];
    const actions = createActions(
      action => dispatched.push(action),
      () => dataOf(),
      () => 'inbox',
      () => {}
    );
    actions.setImportance('a', null);
    actions.commit(['a', 'b'], day);
    actions.uncommit('a', { removeDeadline: true });
    expect(dispatched).toEqual([
      { type: 'SET_ITEMS_IMPORTANCE', ids: ['a'], importance: null },
      { type: 'COMMIT_ITEMS', ids: ['a', 'b'], deadline: day },
      { type: 'UNCOMMIT_ITEMS', ids: ['a'], removeDeadline: true }
    ]);
  });

  it('new tasks and projects start undecided (EM3)', () => {
    const withTask = reducer(dataOf(), {
      type: 'CREATE_TASK',
      id: 'new-task',
      order: 'a0',
      isInbox: true,
      when: 'anytime',
      projectId: null
    });
    expect(withTask.tasks[0].importance).toBeNull();
    const withProject = reducer(dataOf(), { type: 'CREATE_PROJECT', id: 'new-proj', order: 'a0' });
    expect(withProject.projects[0].importance).toBeNull();
  });
});

// E6 (VIEWS_SPEC.md §2.4): a matrix drop is one action carrying each item's importance and/or deadline.
describe('SET_ITEMS_IMPORTANCE_AND_DEADLINE (E6)', () => {
  const day = new Date(2026, 8, 30);
  const other = new Date(2026, 9, 5);

  it('changes importance and deadline of an item together, and leaves absent fields alone', () => {
    const data = dataOf({
      tasks: [
        makeTask({ id: 'a', importance: 'notImportant', deadline: day }),
        makeTask({ id: 'b', importance: 'important', deadline: day })
      ],
      projects: [makeProject({ id: 'p', importance: null })]
    });
    const next = reducer(data, {
      type: 'SET_ITEMS_IMPORTANCE_AND_DEADLINE',
      changes: [
        { id: 'a', importance: 'important', deadline: other },
        { id: 'b', deadline: other },
        { id: 'p', importance: 'notImportant' }
      ]
    });
    expect(next.tasks[0]).toMatchObject({ importance: 'important', deadline: other });
    expect(next.tasks[1]).toMatchObject({ importance: 'important', deadline: other });
    expect(next.projects[0]).toMatchObject({ importance: 'notImportant', deadline: null });
  });

  it('null is a value: undecided and no deadline', () => {
    const data = dataOf({ tasks: [makeTask({ id: 'a', importance: 'committed', deadline: day })] });
    const next = reducer(data, {
      type: 'SET_ITEMS_IMPORTANCE_AND_DEADLINE',
      changes: [{ id: 'a', importance: null, deadline: null }]
    });
    expect(next.tasks[0]).toMatchObject({ importance: null, deadline: null });
  });

  it('skips unknown ids', () => {
    const data = dataOf({ tasks: [makeTask({ id: 'a' })] });
    const next = reducer(data, {
      type: 'SET_ITEMS_IMPORTANCE_AND_DEADLINE',
      changes: [{ id: 'nope', importance: 'important' }]
    });
    expect(next).toEqual(data);
  });

  it('is what setImportanceAndDeadline dispatches', () => {
    const dispatched: Action[] = [];
    createActions(
      action => dispatched.push(action),
      () => dataOf(),
      () => 'inbox',
      () => {}
    ).setImportanceAndDeadline([{ id: 'a', importance: null }]);
    expect(dispatched).toEqual([
      { type: 'SET_ITEMS_IMPORTANCE_AND_DEADLINE', changes: [{ id: 'a', importance: null }] }
    ]);
  });
});

describe('preferences (P3)', () => {
  it('SET_PREFERENCES sets the given preferences and leaves the others alone', () => {
    const data = dataOf({ settings: { weekStartsOn: null, urgencyWindow: 3 } });
    const next = reducer(data, { type: 'SET_PREFERENCES', patch: { weekStartsOn: 0 } });
    expect(next.settings).toEqual({ weekStartsOn: 0, urgencyWindow: 3 });
  });

  it('SET_PREFERENCES with null puts a preference back to the default', () => {
    const data = dataOf({ settings: { weekStartsOn: 2, urgencyWindow: null } });
    const next = reducer(data, { type: 'SET_PREFERENCES', patch: { weekStartsOn: null } });
    expect(next.settings.weekStartsOn).toBeNull();
  });

  it('a patch that changes nothing returns the same data (no change, nothing to sync)', () => {
    const data = dataOf({ settings: { weekStartsOn: 2, urgencyWindow: null } });
    expect(reducer(data, { type: 'SET_PREFERENCES', patch: {} })).toBe(data);
    expect(reducer(data, { type: 'SET_PREFERENCES', patch: { weekStartsOn: 2 } })).toBe(data);
    expect(reducer(data, { type: 'SET_PREFERENCES', patch: { urgencyWindow: undefined } })).toBe(
      data
    );
  });

  it('APPLY_REMOTE_UPSERT for user_settings replaces data.settings', () => {
    const data = dataOf({ settings: { weekStartsOn: 2, urgencyWindow: null } });
    const record = { weekStartsOn: 5, urgencyWindow: 7 } as const;
    const next = reducer(data, {
      type: 'APPLY_REMOTE_UPSERT',
      collection: 'user_settings',
      record: { ...record }
    });
    expect(next.settings).toEqual(record);
  });

  it('an identical remote upsert is a no-op', () => {
    const data = dataOf({ settings: { weekStartsOn: 2, urgencyWindow: null } });
    expect(
      reducer(data, {
        type: 'APPLY_REMOTE_UPSERT',
        collection: 'user_settings',
        record: { weekStartsOn: 2, urgencyWindow: null }
      })
    ).toBe(data);
  });

  it('APPLY_REMOTE_DELETE ignores user_settings', () => {
    const data = dataOf({ settings: { weekStartsOn: 2, urgencyWindow: null } });
    expect(
      reducer(data, { type: 'APPLY_REMOTE_DELETE', collection: 'user_settings', id: 'x' })
    ).toBe(data);
  });

  it('REPLACE_ALL carries settings', () => {
    const next = reducer(dataOf(), {
      type: 'REPLACE_ALL',
      data: dataOf({ settings: { weekStartsOn: 4, urgencyWindow: 2 } })
    });
    expect(next.settings).toEqual({ weekStartsOn: 4, urgencyWindow: 2 });
  });

  it('SET_PREFERENCES is a local action: it is not in REMOTE_ACTION_TYPES', () => {
    expect(REMOTE_ACTION_TYPES.has('SET_PREFERENCES')).toBe(false);
    expect(REMOTE_ACTION_TYPES.has('APPLY_REMOTE_UPSERT')).toBe(true);
  });
});
