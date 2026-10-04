// Covers every row of the plan's "Validation rules (resolveDrop)" table, plus resolveDragIds,
// describeItems and executeDrop.

import { describe, expect, it, vi } from 'vitest';
import type { Project, Tag, Task, ThingsData } from '../models/types';
import {
  describeItems,
  executeDrop,
  resolveDragIds,
  resolveDrop,
  type DropHandlers,
  type DropUi
} from './resolveDrop';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

const NOW = new Date('2026-06-15T12:00:00Z');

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

function makeTag(overrides: Partial<Tag> = {}): Tag {
  return { id: 'tag-1', name: 'A tag', isArea: false, areaOrder: null, ...overrides };
}

function dataOf(overrides: Partial<ThingsData> = {}): ThingsData {
  return { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS, ...overrides };
}

function makeHandlers(): DropHandlers {
  return {
    moveTasksToProject: vi.fn(),
    moveTasksToInbox: vi.fn(),
    setItemsWhen: vi.fn(),
    markItemsAs: vi.fn(),
    deleteItems: vi.fn(),
    undeleteItems: vi.fn(),
    addItemTag: vi.fn(),
    moveToColumn: vi.fn()
  };
}

function makeUi(): DropUi {
  return {
    warn: vi.fn(),
    confirm: vi.fn(),
    pickDate: vi.fn()
  };
}

describe('resolveDragIds', () => {
  it('returns the whole selection when the dragged item is selected', () => {
    expect(resolveDragIds('b', ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('returns just the dragged item when it is not part of the selection', () => {
    expect(resolveDragIds('x', ['a', 'b'])).toEqual(['x']);
  });

  it('returns just the dragged item when there is no selection', () => {
    expect(resolveDragIds('x', [])).toEqual(['x']);
  });
});

describe('describeItems', () => {
  it('quotes a single item name', () => {
    expect(describeItems([makeTask({ name: 'Buy milk' })])).toBe("'Buy milk'");
  });

  it('falls back to New To-Do for an unnamed task', () => {
    expect(describeItems([makeTask({ name: '' })])).toBe("'New To-Do'");
  });

  it('falls back to New project for an unnamed project', () => {
    expect(describeItems([makeProject({ name: '' })])).toBe("'New project'");
  });

  it('counts multiple items', () => {
    expect(describeItems([makeTask({ id: 't1' }), makeTask({ id: 't2' })])).toBe('2 items');
  });
});

describe('resolveDrop: missing ids', () => {
  it('is a noop when every id is missing', () => {
    const data = dataOf();
    expect(resolveDrop(['missing'], { type: 'inbox' }, data, NOW)).toEqual({ kind: 'noop' });
  });
});

describe('resolveDrop: project target', () => {
  it('rejects when the project is missing', () => {
    const data = dataOf({ tasks: [makeTask({ id: 't1' })] });
    const res = resolveDrop(['t1'], { type: 'project', projectId: 'missing' }, data, NOW);
    expect(res).toEqual({ kind: 'reject', message: 'That project is no longer available' });
  });

  it('rejects when the project is not active (deleted)', () => {
    const project = makeProject({ id: 'p1', isDeleted: true });
    const data = dataOf({ projects: [project], tasks: [makeTask({ id: 't1' })] });
    const res = resolveDrop(['t1'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toEqual({ kind: 'reject', message: 'That project is no longer available' });
  });

  it('rejects when the project is not active (someday)', () => {
    const project = makeProject({ id: 'p1', when: 'someday' });
    const data = dataOf({ projects: [project], tasks: [makeTask({ id: 't1' })] });
    const res = resolveDrop(['t1'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toEqual({ kind: 'reject', message: 'That project is no longer available' });
  });

  it('rejects a project dropped onto itself', () => {
    const project = makeProject({ id: 'p1' });
    const data = dataOf({ projects: [project] });
    const res = resolveDrop(['p1'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toEqual({ kind: 'reject', message: "A project can't be moved onto itself" });
  });

  it('rejects a single project dropped onto another project', () => {
    const target = makeProject({ id: 'p1' });
    const dragged = makeProject({ id: 'p2' });
    const data = dataOf({ projects: [target, dragged] });
    const res = resolveDrop(['p2'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toEqual({
      kind: 'reject',
      message: "A project can't be moved into a project"
    });
  });

  it('rejects multiple projects dropped onto another project', () => {
    const target = makeProject({ id: 'p1' });
    const dragged1 = makeProject({ id: 'p2' });
    const dragged2 = makeProject({ id: 'p3' });
    const data = dataOf({ projects: [target, dragged1, dragged2] });
    const res = resolveDrop(['p2', 'p3'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toEqual({
      kind: 'reject',
      message: "Projects can't be moved into a project. Nothing was moved."
    });
  });

  it('is a noop when every task is already in the project', () => {
    const project = makeProject({ id: 'p1' });
    const task = makeTask({ id: 't1', projectId: 'p1' });
    const data = dataOf({ projects: [project], tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toEqual({ kind: 'noop' });
  });

  it('is not a noop when the task is in the project but still in the inbox', () => {
    const project = makeProject({ id: 'p1' });
    const task = makeTask({ id: 't1', projectId: 'p1', isInbox: true });
    const data = dataOf({ projects: [project], tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toMatchObject({ kind: 'apply' });
  });

  it('applies moveToProject to tasks not already in the project', () => {
    const project = makeProject({ id: 'p1' });
    const already = makeTask({ id: 't1', projectId: 'p1' });
    const other = makeTask({ id: 't2', projectId: null });
    const data = dataOf({ projects: [project], tasks: [already, other] });
    const res = resolveDrop(['t1', 't2'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toEqual({
      kind: 'apply',
      effect: { type: 'moveToProject', projectId: 'p1' },
      ids: ['t2'],
      restoreIds: []
    });
  });

  it('restores a deleted task and applies moveToProject to it', () => {
    const project = makeProject({ id: 'p1' });
    const deletedTask = makeTask({ id: 't1', isDeleted: true });
    const data = dataOf({ projects: [project], tasks: [deletedTask] });
    const res = resolveDrop(['t1'], { type: 'project', projectId: 'p1' }, data, NOW);
    expect(res).toEqual({
      kind: 'apply',
      effect: { type: 'moveToProject', projectId: 'p1' },
      ids: ['t1'],
      restoreIds: ['t1']
    });
  });
});

describe('resolveDrop: inbox target', () => {
  it('rejects a single project', () => {
    const data = dataOf({ projects: [makeProject({ id: 'p1' })] });
    const res = resolveDrop(['p1'], { type: 'inbox' }, data, NOW);
    expect(res).toEqual({ kind: 'reject', message: "A project can't be moved to the Inbox" });
  });

  it('rejects multiple projects', () => {
    const data = dataOf({ projects: [makeProject({ id: 'p1' }), makeProject({ id: 'p2' })] });
    const res = resolveDrop(['p1', 'p2'], { type: 'inbox' }, data, NOW);
    expect(res).toEqual({
      kind: 'reject',
      message: "Projects can't be moved to the Inbox. Nothing was moved."
    });
  });

  it('is a noop when every task is already in the inbox', () => {
    const task = makeTask({ id: 't1', isInbox: true });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'inbox' }, data, NOW);
    expect(res).toEqual({ kind: 'noop' });
  });

  it('applies moveToInbox to tasks not already in the inbox', () => {
    const task = makeTask({ id: 't1', projectId: 'p1' });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'inbox' }, data, NOW);
    expect(res).toEqual({
      kind: 'apply',
      effect: { type: 'moveToInbox' },
      ids: ['t1'],
      restoreIds: []
    });
  });

  // K5 (KB15): a canceled task already flagged `isInbox` still applies (reopens) rather than noop-ing —
  // otherwise dropping it on Inbox again would never reopen it.
  it('applies moveToInbox (reopening) to an already-in-inbox canceled task', () => {
    const task = makeTask({ id: 't1', isInbox: true, status: 'canceled', processedAt: NOW });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'inbox' }, data, NOW);
    expect(res).toEqual({
      kind: 'apply',
      effect: { type: 'moveToInbox' },
      ids: ['t1'],
      restoreIds: []
    });
  });
});

describe('resolveDrop: today/anytime/someday targets', () => {
  it('is a noop when every item already effectively belongs to the bucket', () => {
    const task = makeTask({ id: 't1', when: 'today' });
    const data = dataOf({ tasks: [task] });
    expect(resolveDrop(['t1'], { type: 'today' }, data, NOW)).toEqual({ kind: 'noop' });
  });

  it('is not a noop for an inbox task even if it is scheduled for the bucket', () => {
    const task = makeTask({ id: 't1', when: 'today', isInbox: true });
    const data = dataOf({ tasks: [task] });
    expect(resolveDrop(['t1'], { type: 'today' }, data, NOW)).toMatchObject({ kind: 'apply' });
  });

  it('applies setWhen to items not already scheduled for the bucket', () => {
    const task = makeTask({ id: 't1', when: 'anytime' });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'someday' }, data, NOW);
    expect(res).toEqual({
      kind: 'apply',
      effect: { type: 'setWhen', when: 'someday' },
      ids: ['t1'],
      restoreIds: []
    });
  });

  it('restores a deleted item before applying setWhen', () => {
    const task = makeTask({ id: 't1', when: 'today', isDeleted: true });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'today' }, data, NOW);
    expect(res).toEqual({
      kind: 'apply',
      effect: { type: 'setWhen', when: 'today' },
      ids: ['t1'],
      restoreIds: ['t1']
    });
  });

  it('is not a noop for a completed item even if scheduled for the bucket', () => {
    const task = makeTask({ id: 't1', when: 'today', status: 'completed' });
    const data = dataOf({ tasks: [task] });
    expect(resolveDrop(['t1'], { type: 'today' }, data, NOW)).toMatchObject({ kind: 'apply' });
  });

  // K5 (KB16): a board drop's position is threaded straight into the apply resolution.
  it('carries a position through to the apply resolution', () => {
    const task = makeTask({ id: 't1', when: 'anytime' });
    const data = dataOf({ tasks: [task] });
    const position = { afterId: 'a', beforeId: 'b' };
    const res = resolveDrop(['t1'], { type: 'today' }, data, NOW, position);
    expect(res).toMatchObject({ kind: 'apply', position });
  });
});

describe('resolveDrop: upcoming target', () => {
  it('always returns pickDate', () => {
    const task = makeTask({ id: 't1' });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'upcoming' }, data, NOW);
    expect(res).toEqual({ kind: 'pickDate', ids: ['t1'], restoreIds: [], selectedDate: null });
  });

  // K5 (KB16): a board drop's position is threaded straight into the pickDate resolution too.
  it('carries a position through to the pickDate resolution', () => {
    const task = makeTask({ id: 't1' });
    const data = dataOf({ tasks: [task] });
    const position = { afterId: 'a' };
    const res = resolveDrop(['t1'], { type: 'upcoming' }, data, NOW, position);
    expect(res).toMatchObject({ kind: 'pickDate', position });
  });

  it('seeds the selected date from a single already-upcoming item', () => {
    const date = new Date('2026-07-01T00:00:00Z');
    const task = makeTask({ id: 't1', when: 'upcoming', upcomingAt: date });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'upcoming' }, data, NOW);
    expect(res).toEqual({ kind: 'pickDate', ids: ['t1'], restoreIds: [], selectedDate: date });
  });

  // K11 (DATA_MODEL.md §3.1, KB12): `upcomingAt` is kept (not cleared) on a move to Anytime/Someday, so
  // rescheduling back into Upcoming preselects it even though the item isn't currently upcoming.
  it('seeds the selected date from a single item that kept its date while anytime', () => {
    const date = new Date('2026-07-01T00:00:00Z');
    const task = makeTask({ id: 't1', when: 'anytime', upcomingAt: date });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'upcoming' }, data, NOW);
    expect(res).toEqual({ kind: 'pickDate', ids: ['t1'], restoreIds: [], selectedDate: date });
  });

  it('does not seed a date for a multi-item drop', () => {
    const date = new Date('2026-07-01T00:00:00Z');
    const task1 = makeTask({ id: 't1', when: 'upcoming', upcomingAt: date });
    const task2 = makeTask({ id: 't2' });
    const data = dataOf({ tasks: [task1, task2] });
    const res = resolveDrop(['t1', 't2'], { type: 'upcoming' }, data, NOW);
    expect(res).toMatchObject({ kind: 'pickDate', selectedDate: null });
  });

  it('includes restoreIds for a deleted item', () => {
    const task = makeTask({ id: 't1', isDeleted: true });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'upcoming' }, data, NOW);
    expect(res).toEqual({ kind: 'pickDate', ids: ['t1'], restoreIds: ['t1'], selectedDate: null });
  });
});

describe('resolveDrop: logbook target', () => {
  it('is a noop when every item is already processed', () => {
    const task = makeTask({ id: 't1', status: 'completed' });
    const data = dataOf({ tasks: [task] });
    expect(resolveDrop(['t1'], { type: 'logbook' }, data, NOW)).toEqual({ kind: 'noop' });
  });

  it('confirms completing a single item by name', () => {
    const task = makeTask({ id: 't1', name: 'Buy milk' });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'logbook' }, data, NOW);
    expect(res).toEqual({
      kind: 'confirm',
      effect: { type: 'complete' },
      ids: ['t1'],
      restoreIds: [],
      title: 'Logbook',
      message: "Complete 'Buy milk'?",
      confirmLabel: 'Complete',
      tone: 'default'
    });
  });

  it('confirms completing multiple items by count', () => {
    const task1 = makeTask({ id: 't1' });
    const task2 = makeTask({ id: 't2' });
    const data = dataOf({ tasks: [task1, task2] });
    const res = resolveDrop(['t1', 't2'], { type: 'logbook' }, data, NOW);
    expect(res).toMatchObject({ kind: 'confirm', message: 'Complete 2 items?' });
  });

  it('appends the open-tasks note for an unprocessed project with active tasks', () => {
    const project = makeProject({ id: 'p1', name: 'Launch' });
    const active1 = makeTask({ id: 't1', projectId: 'p1' });
    const active2 = makeTask({ id: 't2', projectId: 'p1' });
    const data = dataOf({ projects: [project], tasks: [active1, active2] });
    const res = resolveDrop(['p1'], { type: 'logbook' }, data, NOW);
    expect(res).toMatchObject({
      kind: 'confirm',
      message: "Complete 'Launch'? Its 2 open to-dos will be completed too."
    });
  });

  it('restores deleted items before completing', () => {
    const task = makeTask({ id: 't1', isDeleted: true });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'logbook' }, data, NOW);
    expect(res).toMatchObject({ kind: 'confirm', ids: ['t1'], restoreIds: ['t1'] });
  });
});

describe('resolveDrop: trash target', () => {
  it('is a noop when every item is already deleted', () => {
    const task = makeTask({ id: 't1', isDeleted: true });
    const data = dataOf({ tasks: [task] });
    expect(resolveDrop(['t1'], { type: 'trash' }, data, NOW)).toEqual({ kind: 'noop' });
  });

  it('confirms moving a single item to trash', () => {
    const task = makeTask({ id: 't1', name: 'Buy milk' });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'trash' }, data, NOW);
    expect(res).toEqual({
      kind: 'confirm',
      effect: { type: 'delete' },
      ids: ['t1'],
      restoreIds: [],
      title: 'Trash',
      message: "Move 'Buy milk' to Trash?",
      confirmLabel: 'Move to Trash',
      tone: 'danger'
    });
  });

  it('confirms moving multiple items to trash by count', () => {
    const task1 = makeTask({ id: 't1' });
    const task2 = makeTask({ id: 't2' });
    const data = dataOf({ tasks: [task1, task2] });
    const res = resolveDrop(['t1', 't2'], { type: 'trash' }, data, NOW);
    expect(res).toMatchObject({ kind: 'confirm', message: 'Move 2 items to Trash?' });
  });

  it('only deletes the non-deleted items in a mixed selection, never restoring', () => {
    const alreadyDeleted = makeTask({ id: 't1', isDeleted: true });
    const active = makeTask({ id: 't2' });
    const data = dataOf({ tasks: [alreadyDeleted, active] });
    const res = resolveDrop(['t1', 't2'], { type: 'trash' }, data, NOW);
    expect(res).toMatchObject({ kind: 'confirm', ids: ['t2'], restoreIds: [] });
  });
});

describe('resolveDrop: tag target', () => {
  it('rejects when the tag is missing', () => {
    const task = makeTask({ id: 't1' });
    const data = dataOf({ tasks: [task] });
    const res = resolveDrop(['t1'], { type: 'tag', tagId: 'missing' }, data, NOW);
    expect(res).toEqual({ kind: 'reject', message: 'That tag no longer exists' });
  });

  it('is a noop when every item already has the tag and none are deleted', () => {
    const tag = makeTag({ id: 'g1' });
    const task = makeTask({ id: 't1', tagIds: ['g1'] });
    const data = dataOf({ tags: [tag], tasks: [task] });
    expect(resolveDrop(['t1'], { type: 'tag', tagId: 'g1' }, data, NOW)).toEqual({ kind: 'noop' });
  });

  it('applies addTag to items lacking the tag', () => {
    const tag = makeTag({ id: 'g1' });
    const withTag = makeTask({ id: 't1', tagIds: ['g1'] });
    const withoutTag = makeTask({ id: 't2', tagIds: [] });
    const data = dataOf({ tags: [tag], tasks: [withTag, withoutTag] });
    const res = resolveDrop(['t1', 't2'], { type: 'tag', tagId: 'g1' }, data, NOW);
    expect(res).toEqual({
      kind: 'apply',
      effect: { type: 'addTag', tagId: 'g1' },
      ids: ['t2'],
      restoreIds: []
    });
  });

  it('restores a deleted item that already has the tag and re-applies it', () => {
    const tag = makeTag({ id: 'g1' });
    const deletedWithTag = makeTask({ id: 't1', tagIds: ['g1'], isDeleted: true });
    const data = dataOf({ tags: [tag], tasks: [deletedWithTag] });
    const res = resolveDrop(['t1'], { type: 'tag', tagId: 'g1' }, data, NOW);
    expect(res).toEqual({
      kind: 'apply',
      effect: { type: 'addTag', tagId: 'g1' },
      ids: ['t1'],
      restoreIds: ['t1']
    });
  });
});

describe('executeDrop', () => {
  it('does nothing on noop', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    executeDrop({ kind: 'noop' }, handlers, ui);
    expect(handlers.moveTasksToProject).not.toHaveBeenCalled();
    expect(ui.warn).not.toHaveBeenCalled();
  });

  it('warns on reject', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    executeDrop({ kind: 'reject', message: 'Nope' }, handlers, ui);
    expect(ui.warn).toHaveBeenCalledWith('Nope');
  });

  it('calls the right handler with the right args on apply', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    executeDrop(
      {
        kind: 'apply',
        effect: { type: 'moveToProject', projectId: 'p1' },
        ids: ['t1', 't2'],
        restoreIds: []
      },
      handlers,
      ui
    );
    expect(handlers.moveTasksToProject).toHaveBeenCalledWith(['t1', 't2'], 'p1');
    expect(handlers.undeleteItems).not.toHaveBeenCalled();
  });

  it('restores ids before applying the effect', () => {
    const calls: string[] = [];
    const handlers = makeHandlers();
    (handlers.undeleteItems as ReturnType<typeof vi.fn>).mockImplementation(() =>
      calls.push('undelete')
    );
    (handlers.moveTasksToInbox as ReturnType<typeof vi.fn>).mockImplementation(() =>
      calls.push('move')
    );
    const ui = makeUi();
    executeDrop(
      { kind: 'apply', effect: { type: 'moveToInbox' }, ids: ['t1'], restoreIds: ['t1'] },
      handlers,
      ui
    );
    expect(calls).toEqual(['undelete', 'move']);
    expect(handlers.undeleteItems).toHaveBeenCalledWith(['t1']);
  });

  it('calls addItemTag once per id', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    executeDrop(
      { kind: 'apply', effect: { type: 'addTag', tagId: 'g1' }, ids: ['t1', 't2'], restoreIds: [] },
      handlers,
      ui
    );
    expect(handlers.addItemTag).toHaveBeenCalledTimes(2);
    expect(handlers.addItemTag).toHaveBeenNthCalledWith(1, 't1', 'g1');
    expect(handlers.addItemTag).toHaveBeenNthCalledWith(2, 't2', 'g1');
  });

  it('runs the handler only after onConfirm on confirm', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    executeDrop(
      {
        kind: 'confirm',
        effect: { type: 'delete' },
        ids: ['t1'],
        restoreIds: [],
        title: 'Trash',
        message: 'Move it?',
        confirmLabel: 'Move to Trash',
        tone: 'danger'
      },
      handlers,
      ui
    );
    expect(ui.confirm).toHaveBeenCalledTimes(1);
    expect(handlers.deleteItems).not.toHaveBeenCalled();

    const [req, onConfirm] = (ui.confirm as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(req).toEqual({
      title: 'Trash',
      message: 'Move it?',
      confirmLabel: 'Move to Trash',
      tone: 'danger'
    });

    onConfirm();
    expect(handlers.deleteItems).toHaveBeenCalledWith(['t1']);
  });

  it('calls pickDate with ids, restoreIds and selectedDate', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    const date = new Date('2026-07-01T00:00:00Z');
    executeDrop(
      { kind: 'pickDate', ids: ['t1'], restoreIds: ['t2'], selectedDate: date },
      handlers,
      ui
    );
    expect(ui.pickDate).toHaveBeenCalledWith(['t1'], ['t2'], date, undefined);
  });

  // K5 (VIEWS_SPEC.md §1.3, KB16): a resolution carrying a `position` calls `handlers.moveToColumn`
  // instead of the effect-specific method, for each of the board's three effects.
  it('apply with a position calls moveToColumn instead of the plain effect handler', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    executeDrop(
      {
        kind: 'apply',
        effect: { type: 'setWhen', when: 'today' },
        ids: ['t1'],
        restoreIds: [],
        position: { afterId: 'a', beforeId: 'b' }
      },
      handlers,
      ui
    );
    expect(handlers.moveToColumn).toHaveBeenCalledWith(['t1'], 'today', {
      position: { afterId: 'a', beforeId: 'b' }
    });
    expect(handlers.setItemsWhen).not.toHaveBeenCalled();
  });

  it('apply with a position still restores deleted ids first', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    executeDrop(
      {
        kind: 'apply',
        effect: { type: 'moveToInbox' },
        ids: ['t1'],
        restoreIds: ['t1'],
        position: { afterId: 'a' }
      },
      handlers,
      ui
    );
    expect(handlers.undeleteItems).toHaveBeenCalledWith(['t1']);
    expect(handlers.moveToColumn).toHaveBeenCalledWith(['t1'], 'inbox', {
      position: { afterId: 'a' }
    });
  });

  it('confirm with a position calls moveToColumn(..., "done") once confirmed', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    executeDrop(
      {
        kind: 'confirm',
        effect: { type: 'complete' },
        ids: ['t1'],
        restoreIds: [],
        title: 'Logbook',
        message: 'Complete it?',
        confirmLabel: 'Complete',
        tone: 'default',
        position: { afterId: 'a' }
      },
      handlers,
      ui
    );
    const onConfirm = (ui.confirm as ReturnType<typeof vi.fn>).mock.calls[0][1];
    onConfirm();
    expect(handlers.moveToColumn).toHaveBeenCalledWith(['t1'], 'done', {
      position: { afterId: 'a' }
    });
    expect(handlers.markItemsAs).not.toHaveBeenCalled();
  });

  it('pickDate forwards the position to ui.pickDate', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    const date = new Date('2026-07-01T00:00:00Z');
    executeDrop(
      {
        kind: 'pickDate',
        ids: ['t1'],
        restoreIds: [],
        selectedDate: date,
        position: { afterId: 'a' }
      },
      handlers,
      ui
    );
    expect(ui.pickDate).toHaveBeenCalledWith(['t1'], [], date, { afterId: 'a' });
  });

  it('calls onApplied after an apply', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    const onApplied = vi.fn();
    const effect = { type: 'moveToInbox' as const };
    executeDrop({ kind: 'apply', effect, ids: ['t1'], restoreIds: [] }, handlers, ui, onApplied);
    expect(onApplied).toHaveBeenCalledWith(effect, ['t1']);
  });

  it('calls onApplied after a confirmed action, not before', () => {
    const handlers = makeHandlers();
    const ui = makeUi();
    const onApplied = vi.fn();
    const effect = { type: 'complete' as const };
    executeDrop(
      {
        kind: 'confirm',
        effect,
        ids: ['t1'],
        restoreIds: [],
        title: 'Logbook',
        message: 'Complete it?',
        confirmLabel: 'Complete',
        tone: 'default'
      },
      handlers,
      ui,
      onApplied
    );
    expect(onApplied).not.toHaveBeenCalled();

    const [, onConfirm] = (ui.confirm as ReturnType<typeof vi.fn>).mock.calls[0];
    onConfirm();
    expect(onApplied).toHaveBeenCalledWith(effect, ['t1']);
  });
});
