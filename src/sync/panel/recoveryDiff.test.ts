import { describe, expect, it } from 'vitest';
import { diffRecoverySlot } from './recoveryDiff';
import type { Task, ThingsData } from '../../models/types';
import type { RecoverySlot } from '../types';
import { EMPTY_USER_SETTINGS } from '../../models/preferences';

function task(overrides: Partial<Task> = {}): Task {
  return {
    kind: 'task',
    id: 'tsk000000000001',
    name: 'Buy milk',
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
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    tagIds: [],
    subtasks: [],
    isInbox: true,
    projectId: null,
    ...overrides
  };
}

const EMPTY: ThingsData = { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS };

function slotWith(data: ThingsData): RecoverySlot {
  return {
    id: 'slot1',
    createdAt: '2026-09-25T00:00:00.000Z',
    reason: 'count-regressed',
    data,
    outbox: [],
    serverCounts: { tasks: 0, projects: 0, tags: 0 },
    knownCounts: { tasks: 0, projects: 0, tags: 0 }
  };
}

describe('diffRecoverySlot', () => {
  it('reports a record in the slot but missing from current data', () => {
    const lost = task();
    const slot = slotWith({ ...EMPTY, tasks: [lost] });

    const diff = diffRecoverySlot(slot, EMPTY);

    expect(diff).toEqual([
      { collection: 'tasks', id: lost.id, name: 'Buy milk', status: 'missing' }
    ]);
  });

  it('reports which fields differ for a record present in both', () => {
    const slotTask = task({ name: 'Buy milk', notes: 'skim' });
    const currentTask = task({ name: 'Buy oat milk', notes: 'skim' });
    const slot = slotWith({ ...EMPTY, tasks: [slotTask] });
    const current: ThingsData = { ...EMPTY, tasks: [currentTask] };

    const diff = diffRecoverySlot(slot, current);

    expect(diff).toEqual([
      {
        collection: 'tasks',
        id: slotTask.id,
        name: 'Buy milk',
        status: 'differs',
        differingFields: ['name']
      }
    ]);
  });

  it('compares a project areaOrder map by value and a tag by its area fields (AF1)', () => {
    const project = (areaOrder: Record<string, string>) => ({
      kind: 'project' as const,
      id: 'prj000000000001',
      name: 'P',
      notes: '',
      order: 'a0',
      status: 'new' as const,
      when: 'anytime' as const,
      isDeleted: false,
      deadline: null,
      upcomingAt: null,
      processedAt: null,
      deletedAt: null,
      importance: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      tagIds: [],
      areaOrder
    });
    const slot = slotWith({
      ...EMPTY,
      projects: [project({ g: 'a0' })],
      tags: [{ id: 'tag000000000001', name: 'Work', isArea: true, areaOrder: 'a0' }]
    });
    const same = diffRecoverySlot(slot, {
      ...EMPTY,
      projects: [project({ g: 'a0' })],
      tags: [{ id: 'tag000000000001', name: 'Work', isArea: true, areaOrder: 'a0' }]
    });
    expect(same).toEqual([]);

    const changed = diffRecoverySlot(slot, {
      ...EMPTY,
      projects: [project({ g: 'a1' })],
      tags: [{ id: 'tag000000000001', name: 'Work', isArea: false, areaOrder: null }]
    });
    expect(changed.map(entry => entry.status === 'differs' && entry.differingFields)).toEqual([
      ['areaOrder'],
      ['isArea', 'areaOrder']
    ]);
  });

  it('says nothing about a record that matches exactly', () => {
    const t = task();
    const slot = slotWith({ ...EMPTY, tasks: [t] });
    const current: ThingsData = { ...EMPTY, tasks: [{ ...t }] };

    expect(diffRecoverySlot(slot, current)).toEqual([]);
  });

  it('falls back to the id when the slot record has no name', () => {
    const t = task({ name: '' });
    const slot = slotWith({ ...EMPTY, tasks: [t] });

    const diff = diffRecoverySlot(slot, EMPTY);

    expect(diff[0].name).toBe(t.id);
  });

  it('ignores a record only present in current data (created after the rollback)', () => {
    const slot = slotWith(EMPTY);
    const current: ThingsData = { ...EMPTY, tasks: [task()] };

    expect(diffRecoverySlot(slot, current)).toEqual([]);
  });

  it('compares tagIds arrays and dates correctly', () => {
    const slotTask = task({ tagIds: ['tag1'], deadline: new Date('2026-01-05T00:00:00.000Z') });
    const currentTask = task({
      tagIds: ['tag1', 'tag2'],
      deadline: new Date('2026-01-05T00:00:00.000Z')
    });
    const slot = slotWith({ ...EMPTY, tasks: [slotTask] });
    const current: ThingsData = { ...EMPTY, tasks: [currentTask] };

    const diff = diffRecoverySlot(slot, current);

    expect(diff).toHaveLength(1);
    expect(diff[0].differingFields).toEqual(['tagIds']);
  });
});
