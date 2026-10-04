import { describe, expect, it } from 'vitest';
import type { Project, Tag, Task, ThingsData } from '../models/types';
import { diffThingsData } from './diff';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    kind: 'task',
    name: 'Write tests',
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
    ...overrides
  };
}

function makeTag(overrides: Partial<Tag> = {}): Tag {
  return { id: 'tag-1', name: 'Work', ...overrides };
}

function dataOf(overrides: Partial<ThingsData> = {}): ThingsData {
  return { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS, ...overrides };
}

describe('diffThingsData', () => {
  it('returns no changes for a no-op', () => {
    const data = dataOf({ tasks: [makeTask()], projects: [makeProject()], tags: [makeTag()] });
    expect(diffThingsData(data, data)).toEqual([]);
    // Also true for a deep-equal-but-different-reference snapshot.
    const clone = dataOf({
      tasks: [makeTask()],
      projects: [makeProject()],
      tags: [makeTag()]
    });
    expect(diffThingsData(data, clone)).toEqual([]);
  });

  // E4: importance is a synced field; `null` (undecided, on purpose: EM3) is a value like any other.
  it('an importance change is its own field update, including back to null', () => {
    const before = makeTask({ importance: 'committed' });
    const undecided = { ...before, importance: null };
    expect(diffThingsData(dataOf({ tasks: [before] }), dataOf({ tasks: [undecided] }))).toEqual([
      { collection: 'tasks', op: 'update', id: before.id, fields: { importance: null } }
    ]);

    const project = makeProject({ importance: null });
    const decided = { ...project, importance: 'important' as const };
    expect(
      diffThingsData(dataOf({ projects: [project] }), dataOf({ projects: [decided] }))
    ).toEqual([
      { collection: 'projects', op: 'update', id: project.id, fields: { importance: 'important' } }
    ]);
  });

  it('a commit is one update carrying importance and deadline together', () => {
    const before = makeTask({ deadline: null });
    const after = { ...before, importance: 'committed' as const, deadline: new Date(2026, 5, 20) };
    const changes = diffThingsData(dataOf({ tasks: [before] }), dataOf({ tasks: [after] }));
    expect(changes).toHaveLength(1);
    expect(Object.keys(changes[0].fields ?? {}).sort()).toEqual(['deadline', 'importance']);
  });

  it('an update only includes the fields that actually changed', () => {
    const before = makeTask({ name: 'Old name', notes: 'Old notes' });
    const after = { ...before, name: 'New name' };

    const changes = diffThingsData(dataOf({ tasks: [before] }), dataOf({ tasks: [after] }));

    expect(changes).toEqual([
      { collection: 'tasks', op: 'update', id: before.id, fields: { name: 'New name' } }
    ]);
  });

  it('compares Date fields by value, not by reference', () => {
    const before = makeTask({ deadline: new Date('2026-02-01T12:00:00Z') });
    const after = makeTask({ deadline: new Date('2026-02-01T12:00:00Z') }); // new Date instance, same value

    const changes = diffThingsData(dataOf({ tasks: [before] }), dataOf({ tasks: [after] }));
    expect(changes).toEqual([]);

    const changedAfter = makeTask({ deadline: new Date('2026-02-02T12:00:00Z') });
    const changedChanges = diffThingsData(
      dataOf({ tasks: [before] }),
      dataOf({ tasks: [changedAfter] })
    );
    expect(changedChanges).toEqual([
      {
        collection: 'tasks',
        op: 'update',
        id: before.id,
        fields: { deadline: changedAfter.deadline }
      }
    ]);
  });

  it('deep-compares subtasks', () => {
    const before = makeTask({
      subtasks: [{ id: 'sub-1', name: 'Step one', isCompleted: false }]
    });
    const sameShape = makeTask({
      subtasks: [{ id: 'sub-1', name: 'Step one', isCompleted: false }]
    });

    expect(diffThingsData(dataOf({ tasks: [before] }), dataOf({ tasks: [sameShape] }))).toEqual([]);

    const changedSubtasks = makeTask({
      subtasks: [{ id: 'sub-1', name: 'Step one', isCompleted: true }]
    });
    const changes = diffThingsData(
      dataOf({ tasks: [before] }),
      dataOf({ tasks: [changedSubtasks] })
    );
    expect(changes).toEqual([
      {
        collection: 'tasks',
        op: 'update',
        id: before.id,
        fields: { subtasks: changedSubtasks.subtasks }
      }
    ]);
  });

  it('orders creates as tags, then projects, then tasks', () => {
    const tag = makeTag();
    const project = makeProject();
    const task = makeTask();

    const changes = diffThingsData(
      dataOf(),
      dataOf({ tags: [tag], projects: [project], tasks: [task] })
    );

    expect(changes.map(change => change.collection)).toEqual(['tags', 'projects', 'tasks']);
    expect(changes.every(change => change.op === 'create')).toBe(true);
  });

  it('orders deletes as tasks, then projects, then tags', () => {
    const tag = makeTag();
    const project = makeProject();
    const task = makeTask();

    const changes = diffThingsData(
      dataOf({ tags: [tag], projects: [project], tasks: [task] }),
      dataOf()
    );

    expect(changes.map(change => change.collection)).toEqual(['tasks', 'projects', 'tags']);
    expect(changes.every(change => change.op === 'delete')).toBe(true);
  });
});
