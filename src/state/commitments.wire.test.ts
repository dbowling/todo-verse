// E5 (roadmap): "verify one record update per action on the wire". The store's `commit`/`uncommit` (and the
// task editor's draft path, which sends one `updateTask` patch) each produce exactly one `update` change
// per affected record, importance and deadline together, through the same `diffThingsData` the sync engine
// feeds on. Refusals produce no change at all.

import { describe, expect, it } from 'vitest';
import type { Project, Task, ThingsData } from '../models/types';
import { sortByOrder } from '../models/order';
import { planReorder } from '../components/ItemsList/reorder';
import { sortCommittedFirst } from '../components/Commitments/commitmentsModel';
import { createActions, type ThingsActions } from './actions';
import { diffThingsData, type Change } from './diff';
import { dropChanges, planMatrixDrop } from '../components/EisenhowerMatrix/matrixDrop';
import { reducer, type Action } from './reducer';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

const due = new Date(2026, 8, 30);
const picked = new Date(2026, 9, 5);

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 'tsk000000000001',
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

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'prj000000000001',
    kind: 'project',
    name: 'A project',
    notes: '',
    order: 'a1',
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

/** Runs `run` against `initial` and returns every change the store would send to the sync engine. */
function wire(initial: ThingsData, run: (actions: ThingsActions) => void) {
  let data = initial;
  const changes: Change[] = [];
  const actions = createActions(
    (action: Action) => {
      const next = reducer(data, action);
      changes.push(...diffThingsData(data, next));
      data = next;
    },
    () => data,
    () => 'today',
    () => {}
  );
  run(actions);
  return { data, changes };
}

const fieldNames = (change: Change) => Object.keys(change.fields ?? {}).sort();

describe('commit / uncommit on the wire (E5)', () => {
  it('commit with a deadline: one update carrying only importance', () => {
    const { changes } = wire(
      { tasks: [task({ deadline: due })], projects: [], tags: [], settings: EMPTY_USER_SETTINGS },
      a => a.commit(['tsk000000000001'])
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ collection: 'tasks', op: 'update', id: 'tsk000000000001' });
    expect(fieldNames(changes[0])).toEqual(['importance']);
  });

  it('commit without a deadline, given one: one update with importance and deadline together', () => {
    const { data, changes } = wire(
      {
        tasks: [task()],
        projects: [project({ deadline: due })],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      },
      a => a.commit(['tsk000000000001', 'prj000000000001'], picked)
    );
    expect(changes).toHaveLength(2);
    expect(fieldNames(changes.find(c => c.collection === 'tasks')!)).toEqual([
      'deadline',
      'importance'
    ]);
    expect(fieldNames(changes.find(c => c.collection === 'projects')!)).toEqual(['importance']);
    // The project already had a deadline, and keeps it.
    expect(data.projects[0].deadline).toEqual(due);
    expect(data.tasks[0]).toMatchObject({ importance: 'committed', deadline: picked });
  });

  it('commit without a deadline and none given is refused: no change on the wire', () => {
    const { data, changes } = wire(
      { tasks: [task()], projects: [], tags: [], settings: EMPTY_USER_SETTINGS },
      a => a.commit(['tsk000000000001'])
    );
    expect(changes).toEqual([]);
    expect(data.tasks[0].importance).toBeNull();
  });

  it('uncommit keeping the deadline: one update, importance only', () => {
    const { changes, data } = wire(
      {
        tasks: [],
        projects: [project({ importance: 'committed', deadline: due })],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      },
      a => a.uncommit(['prj000000000001'], { removeDeadline: false })
    );
    expect(changes).toHaveLength(1);
    expect(fieldNames(changes[0])).toEqual(['importance']);
    expect(data.projects[0]).toMatchObject({ importance: 'important', deadline: due });
  });

  it('uncommit removing the deadline: one update with importance and deadline together', () => {
    const { changes, data } = wire(
      {
        tasks: [task({ importance: 'committed', deadline: due })],
        projects: [],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      },
      a => a.uncommit(['tsk000000000001'], { removeDeadline: true })
    );
    expect(changes).toHaveLength(1);
    expect(fieldNames(changes[0])).toEqual(['deadline', 'importance']);
    expect(data.tasks[0]).toMatchObject({ importance: 'important', deadline: null });
  });

  it('uncommit only touches committed items', () => {
    const { changes } = wire(
      {
        tasks: [task({ importance: 'notImportant', deadline: due })],
        projects: [],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      },
      a => a.uncommit(['tsk000000000001'], { removeDeadline: true })
    );
    expect(changes).toEqual([]);
  });

  it('the editor draft path (updateTask with importance and deadline) is one update', () => {
    const { changes } = wire(
      { tasks: [task()], projects: [], tags: [], settings: EMPTY_USER_SETTINGS },
      a => a.updateTask('tsk000000000001', { importance: 'committed', deadline: picked })
    );
    expect(changes).toHaveLength(1);
    expect(fieldNames(changes[0])).toEqual(['deadline', 'importance']);
  });

  it('setImportance(null) is a value: one update back to undecided', () => {
    const { changes } = wire(
      {
        tasks: [task({ importance: 'important' })],
        projects: [],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      },
      a => a.setImportance('tsk000000000001', null)
    );
    expect(changes).toEqual([
      { collection: 'tasks', op: 'update', id: 'tsk000000000001', fields: { importance: null } }
    ]);
  });
});

describe('a drag inside a committed-first list changes one order key (E5)', () => {
  it('moves an uncommitted item within its group without touching the committed item', () => {
    // The committed item has the largest key, so it only sorts first because of the group rule.
    const items = [
      task({ id: 'tsk0000000000c1', order: 'a9', importance: 'committed', deadline: due }),
      task({ id: 'tsk0000000000a1', order: 'a0' }),
      task({ id: 'tsk0000000000a2', order: 'a1' }),
      task({ id: 'tsk0000000000a3', order: 'a2' })
    ];
    const shown = sortCommittedFirst(sortByOrder(items));
    expect(shown.map(i => i.id)).toEqual([
      'tsk0000000000c1',
      'tsk0000000000a1',
      'tsk0000000000a2',
      'tsk0000000000a3'
    ]);
    const groups = new Map<string, unknown>(shown.map(i => [i.id, i.importance === 'committed']));
    const ids = planReorder(
      shown.map(i => i.id),
      'tsk0000000000a3',
      'tsk0000000000a1',
      groups
    )!;

    const { changes } = wire(
      { tasks: items, projects: [], tags: [], settings: EMPTY_USER_SETTINGS },
      a => a.reorderItems(ids)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].id).toBe('tsk0000000000a3');
    expect(fieldNames(changes[0])).toEqual(['order']);

    // And dropping it among the committed items is refused.
    expect(
      planReorder(
        shown.map(i => i.id),
        'tsk0000000000a3',
        'tsk0000000000c1',
        groups
      )
    ).toBeNull();
  });
});

// E6: a matrix drop through the drop planner and the one store action.
describe('a matrix drop on the wire (E6)', () => {
  const now = new Date(2026, 8, 28, 10, 30);
  const today = new Date(2026, 8, 28);

  it('into an Urgent quadrant: one update per item, importance and deadline together', () => {
    const items = [
      task({ id: 'tsk0000000000a1' }),
      task({ id: 'tsk0000000000a2', importance: 'important' })
    ];
    const plan = planMatrixDrop(items, 'do', now, true, 1);
    const { changes, data } = wire(
      { tasks: items, projects: [], tags: [], settings: EMPTY_USER_SETTINGS },
      a => a.setImportanceAndDeadline(dropChanges(plan, { deadline: today }))
    );
    expect(changes).toHaveLength(2);
    expect(fieldNames(changes.find(c => c.id === 'tsk0000000000a1')!)).toEqual([
      'deadline',
      'importance'
    ]);
    // Already important: only the deadline changes.
    expect(fieldNames(changes.find(c => c.id === 'tsk0000000000a2')!)).toEqual(['deadline']);
    expect(data.tasks.map(t => t.deadline)).toEqual([today, today]);
  });

  it('uncommitting into Not important and removing the deadline is one update', () => {
    const item = task({ importance: 'committed', deadline: today });
    const plan = planMatrixDrop([item], 'eliminate', now, true, 1);
    const { changes } = wire(
      { tasks: [item], projects: [], tags: [], settings: EMPTY_USER_SETTINGS },
      a => a.setImportanceAndDeadline(dropChanges(plan, { deadline: null, removedIds: [item.id] }))
    );
    expect(changes).toHaveLength(1);
    expect(fieldNames(changes[0])).toEqual(['deadline', 'importance']);
  });

  it('into Unsorted writes importance: null and keeps the deadline', () => {
    const item = task({ importance: 'important', deadline: today });
    const plan = planMatrixDrop([item], 'unsorted', now, true, 1);
    const { changes } = wire(
      { tasks: [item], projects: [], tags: [], settings: EMPTY_USER_SETTINGS },
      a => a.setImportanceAndDeadline(dropChanges(plan))
    );
    expect(changes).toEqual([
      { collection: 'tasks', op: 'update', id: item.id, fields: { importance: null } }
    ]);
  });
});
