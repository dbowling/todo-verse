// Covers a few of the business rules from DATA_MODEL.md §3 that are easy to get subtly wrong when
// porting mutations by hand. See `src/state/reducer.ts` for the rules themselves.

import { describe, expect, it } from 'vitest';
import type { Project, Task, ThingsData } from '../models/types';
import { createActions } from './actions';
import { REMOTE_ACTION_TYPES, reducer, type Action } from './reducer';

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

  describe('ADD_TASK / ADD_PROJECT', () => {
    const TASK_ID = 'abcde12345fghij';
    const PROJECT_ID = 'zyxwv98765utsrq';

    it('inserts the task exactly as given, keeping its creation date', () => {
      const task = makeTask({
        id: TASK_ID,
        name: 'Imported',
        order: 'a5',
        isInbox: true,
        createdAt: new Date('2024-02-03T04:05:06Z')
      });

      const next = reducer(dataOf(), { type: 'ADD_TASK', task });

      expect(next.tasks).toEqual([task]);
      expect(next.tasks[0].createdAt.toISOString()).toBe('2024-02-03T04:05:06.000Z');
    });

    it('ignores a duplicate id, returning the same data', () => {
      const data = dataOf({ tasks: [makeTask({ id: TASK_ID, name: 'First' })] });

      const next = reducer(data, {
        type: 'ADD_TASK',
        task: makeTask({ id: TASK_ID, name: 'Second' })
      });

      expect(next).toBe(data);
    });

    it.each(['task-1', 'ABCDE12345FGHIJ', 'abcde12345fghi', 'abcde12345fghijk', ''])(
      'ignores the malformed id %j',
      id => {
        const data = dataOf();
        expect(reducer(data, { type: 'ADD_TASK', task: makeTask({ id }) })).toBe(data);
        expect(reducer(data, { type: 'ADD_PROJECT', project: makeProject({ id }) })).toBe(data);
      }
    );

    it('reopens a completed project when an active task is added to it, like CREATE_TASK', () => {
      const project = makeProject({
        id: PROJECT_ID,
        status: 'completed',
        processedAt: new Date('2026-01-02T00:00:00Z')
      });
      const data = dataOf({ projects: [project] });

      const next = reducer(data, {
        type: 'ADD_TASK',
        task: makeTask({ id: TASK_ID, projectId: PROJECT_ID })
      });

      expect(next.projects[0].status).toBe('new');
    });

    it('leaves a completed project alone when the added task is itself completed', () => {
      const project = makeProject({ id: PROJECT_ID, status: 'completed' });
      const next = reducer(dataOf({ projects: [project] }), {
        type: 'ADD_TASK',
        task: makeTask({ id: TASK_ID, projectId: PROJECT_ID, status: 'completed' })
      });

      expect(next.projects[0].status).toBe('completed');
    });

    it('inserts a project as given and ignores a duplicate', () => {
      const project = makeProject({ id: PROJECT_ID, name: 'Home', order: 'a7' });
      const once = reducer(dataOf(), { type: 'ADD_PROJECT', project });
      expect(once.projects).toEqual([project]);

      const twice = reducer(once, { type: 'ADD_PROJECT', project: { ...project, name: 'Other' } });
      expect(twice).toBe(once);
    });

    it('is a local action: not in REMOTE_ACTION_TYPES', () => {
      expect(REMOTE_ACTION_TYPES.has('ADD_TASK')).toBe(false);
      expect(REMOTE_ACTION_TYPES.has('ADD_PROJECT')).toBe(false);
    });

    it('is reachable through createActions().addTask / addProject', () => {
      let data = dataOf();
      const actions = createActions(
        action => {
          data = reducer(data, action);
        },
        () => data,
        () => 'inbox',
        () => {}
      );

      actions.addProject(makeProject({ id: PROJECT_ID }));
      actions.addTask(makeTask({ id: TASK_ID, projectId: PROJECT_ID }));

      expect(data.projects.map(p => p.id)).toEqual([PROJECT_ID]);
      expect(data.tasks.map(t => t.id)).toEqual([TASK_ID]);
    });
  });
});
