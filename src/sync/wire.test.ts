import { describe, expect, it } from 'vitest';
import { diffThingsData, SETTINGS_ID } from '../state/diff';
import { reducer } from '../state/reducer';
import { sampleData, sampleTag } from '../fixtures/sampleData';
import type { ThingsData } from '../models/types';
import { toWireChanges } from './wire';

const USER_ID = 'usr000000000001';
const NOW = new Date('2026-02-01T12:00:00.000Z');

function withTrashedProjectAndTasks(): ThingsData {
  const projectId = 'prjtrashed00000';
  const taskId = 'tsktrashedproj0';
  return {
    ...sampleData,
    projects: [
      ...sampleData.projects,
      {
        kind: 'project',
        id: projectId,
        name: 'Abandoned project',
        notes: '',
        order: 'zz',
        status: 'new',
        when: 'anytime',
        isDeleted: true,
        deadline: null,
        upcomingAt: null,
        processedAt: null,
        deletedAt: NOW,
        importance: null,
        createdAt: NOW,
        tagIds: [],
        areaOrder: {}
      }
    ],
    tasks: [
      ...sampleData.tasks,
      {
        kind: 'task',
        id: taskId,
        name: 'Orphaned task',
        notes: '',
        order: 'z0',
        status: 'new',
        when: 'anytime',
        isDeleted: false,
        isInbox: false,
        projectId,
        deadline: null,
        upcomingAt: null,
        processedAt: null,
        deletedAt: null,
        importance: null,
        createdAt: NOW,
        tagIds: [],
        subtasks: []
      }
    ]
  };
}

describe('toWireChanges: Empty Trash (destroyDeletedItems)', () => {
  it('purges a deleted project and its tasks with one identical purgedAt', () => {
    const before = withTrashedProjectAndTasks();
    const after = reducer(before, { type: 'DESTROY_DELETED_ITEMS' });
    const changes = diffThingsData(before, after);
    const wire = toWireChanges(changes, { userId: USER_ID, now: NOW });

    const projectChange = wire.find(c => c.collection === 'projects' && c.id === 'prjtrashed00000');
    const taskChange = wire.find(c => c.collection === 'tasks' && c.id === 'tsktrashedproj0');
    expect(projectChange).toMatchObject({ op: 'update', fields: { purgedAt: NOW.toISOString() } });
    expect(taskChange).toMatchObject({ op: 'update', fields: { purgedAt: NOW.toISOString() } });

    // one shared timestamp (D14 undo relies on this)
    expect(projectChange!.fields.purgedAt).toBe(taskChange!.fields.purgedAt);

    // no wire change is a bare 'delete' op — WireChange has no such op
    for (const c of wire) {
      expect(c.op).not.toBe('delete');
    }
  });
});

describe('toWireChanges: deleteTag', () => {
  it('sends the tag deletedAt tombstone plus the items whose tagIds changed', () => {
    const before = sampleData;
    const after = reducer(before, { type: 'DELETE_TAG', id: sampleTag.id });
    const changes = diffThingsData(before, after);
    const wire = toWireChanges(changes, { userId: USER_ID, now: NOW });

    const tagChange = wire.find(c => c.collection === 'tags' && c.id === sampleTag.id);
    expect(tagChange).toMatchObject({ op: 'update', fields: { deletedAt: NOW.toISOString() } });

    // Every item that referenced the tag gets a tags-field update, not a delete.
    const previouslyTagged = [...before.tasks, ...before.projects].filter(item =>
      item.tagIds.includes(sampleTag.id)
    );
    expect(previouslyTagged.length).toBeGreaterThan(0);
    for (const item of previouslyTagged) {
      const collection = item.kind === 'task' ? 'tasks' : 'projects';
      const itemChange = wire.find(c => c.collection === collection && c.id === item.id);
      expect(itemChange, `expected an update for ${collection}/${item.id}`).toBeDefined();
      expect(itemChange!.op).toBe('update');
      expect((itemChange!.fields.tags as string[]).includes(sampleTag.id)).toBe(false);
    }
  });
});

describe('toWireChanges: create and update', () => {
  it('creates a task with mapped fields and never sends createdAt or kind', () => {
    const before = sampleData;
    const after = reducer(before, {
      type: 'CREATE_TASK',
      id: 'tsknewwire0000',
      order: 'zz9',
      isInbox: true,
      when: 'anytime',
      projectId: null
    });
    const changes = diffThingsData(before, after);
    const wire = toWireChanges(changes, { userId: USER_ID, now: NOW });

    const createChange = wire.find(c => c.op === 'create' && c.id === 'tsknewwire0000');
    expect(createChange).toBeDefined();
    expect(createChange!.fields).not.toHaveProperty('createdAt');
    expect(createChange!.fields).not.toHaveProperty('kind');
    expect(createChange!.fields).not.toHaveProperty('id');
    expect(createChange!.fields.user).toBe(USER_ID);
    expect(createChange!.fields.isInbox).toBe(true);
    expect(createChange!.fields.project).toBe('');
  });

  it('updates only the changed field', () => {
    const before = sampleData;
    const taskId = before.tasks[0].id;
    const after = reducer(before, { type: 'SET_ITEM_NAME', id: taskId, name: 'Renamed' });
    const changes = diffThingsData(before, after);
    const wire = toWireChanges(changes, { userId: USER_ID, now: NOW });

    expect(wire).toEqual([
      { collection: 'tasks', op: 'update', id: taskId, fields: { name: 'Renamed' } }
    ]);
  });
});

describe('toWireChanges: a drag', () => {
  it('produces exactly one update whose only field is order', () => {
    const before = sampleData;
    // Move the last of the first few same-list items to the front, forcing exactly one key to change
    // (see DATA_MODEL §3.3: reorderKeys is LIS-based, only items outside the longest sorted run move).
    const listIds = before.tasks
      .filter(t => t.when === 'anytime' && !t.isDeleted && !t.projectId)
      .map(t => t.id);
    expect(listIds.length).toBeGreaterThan(1);
    const reordered = [listIds[listIds.length - 1], ...listIds.slice(0, -1)];

    const after = reducer(before, { type: 'REORDER_ITEMS', ids: reordered });
    const changes = diffThingsData(before, after);
    const wire = toWireChanges(changes, { userId: USER_ID, now: NOW });

    expect(wire).toHaveLength(1);
    expect(wire[0].op).toBe('update');
    expect(Object.keys(wire[0].fields)).toEqual(['order']);
  });
});

describe('toWireChanges: user_settings', () => {
  it('rewrites SETTINGS_ID to the signed-in user id and adds no `user` field', () => {
    const wire = toWireChanges(
      [{ collection: 'user_settings', op: 'update', id: SETTINGS_ID, fields: { weekStartsOn: 0 } }],
      { userId: USER_ID, now: NOW }
    );
    expect(wire).toEqual([
      { collection: 'user_settings', op: 'update', id: USER_ID, fields: { weekStartsOn: 'sunday' } }
    ]);
    expect(wire[0].fields).not.toHaveProperty('user');
  });

  it('maps null back to the empty string so the default clears the stored value', () => {
    const wire = toWireChanges(
      [
        {
          collection: 'user_settings',
          op: 'update',
          id: SETTINGS_ID,
          fields: { weekStartsOn: null, urgencyWindow: 7 }
        }
      ],
      { userId: USER_ID, now: NOW }
    );
    expect(wire[0].fields).toEqual({ weekStartsOn: '', urgencyWindow: '7days' });
  });

  it('goes end to end from a reducer action through the diff', () => {
    const next = reducer(sampleData, { type: 'SET_PREFERENCES', patch: { urgencyWindow: 3 } });
    const wire = toWireChanges(diffThingsData(sampleData, next), { userId: USER_ID, now: NOW });
    expect(wire).toEqual([
      { collection: 'user_settings', op: 'update', id: USER_ID, fields: { urgencyWindow: '3days' } }
    ]);
  });

  it('refuses a create or a delete for user_settings', () => {
    expect(() =>
      toWireChanges([{ collection: 'user_settings', op: 'create', id: SETTINGS_ID, fields: {} }], {
        userId: USER_ID,
        now: NOW
      })
    ).toThrow(/server/);
    expect(() =>
      toWireChanges([{ collection: 'user_settings', op: 'delete', id: SETTINGS_ID }], {
        userId: USER_ID,
        now: NOW
      })
    ).toThrow(/never deleted/);
  });
});
