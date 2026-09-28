import { addDays, endOfDay, startOfDay, subDays } from 'date-fns';
import { describe, expect, it } from 'vitest';
import type { Task } from '../../models/types';
import {
  cellFor,
  effectiveImportance,
  groupIntoCells,
  isUrgent,
  type Importance
} from './matrixModel';

const now = new Date(2026, 8, 28, 10, 30);

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id,
    kind: 'task',
    name: id,
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: now,
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null,
    ...patch
  };
}

describe('isUrgent (EM1)', () => {
  it('is false without a deadline', () => {
    expect(isUrgent(task('a'), now)).toBe(false);
  });

  it('is true for a deadline today, at any time of day, and for overdue ones', () => {
    expect(isUrgent(task('a', { deadline: startOfDay(now) }), now)).toBe(true);
    expect(isUrgent(task('a', { deadline: endOfDay(now) }), now)).toBe(true);
    expect(isUrgent(task('a', { deadline: subDays(now, 4) }), now)).toBe(true);
  });

  it('is false from tomorrow on', () => {
    expect(isUrgent(task('a', { deadline: startOfDay(addDays(now, 1)) }), now)).toBe(false);
  });
});

describe('cellFor (VIEWS_SPEC.md §2.3)', () => {
  it('maps importance x urgency onto the four quadrants and the tray', () => {
    expect(cellFor('committed', true)).toBe('do');
    expect(cellFor('important', true)).toBe('do');
    expect(cellFor('important', false)).toBe('schedule');
    expect(cellFor('committed', false)).toBe('schedule');
    expect(cellFor('notImportant', true)).toBe('delegate');
    expect(cellFor('notImportant', false)).toBe('eliminate');
    expect(cellFor(null, true)).toBe('unsorted');
    expect(cellFor(null, false)).toBe('unsorted');
  });
});

describe('groupIntoCells', () => {
  it('puts committed items first, then orders by the order key', () => {
    const map: Record<string, Importance> = { a: 'important', b: 'committed', c: 'important' };
    const items = [
      task('a', { order: 'a2' }),
      task('b', { order: 'a3' }),
      task('c', { order: 'a1' })
    ];
    const cells = groupIntoCells(items, id => map[id] ?? null, now);
    expect(cells.schedule.map(item => item.id)).toEqual(['b', 'c', 'a']);
  });

  it('leaves undecided items in the tray whatever their deadline', () => {
    const items = [task('a', { deadline: now }), task('b')];
    const cells = groupIntoCells(items, () => null, now);
    expect(cells.unsorted.map(item => item.id)).toEqual(['a', 'b']);
    expect(cells.do).toHaveLength(0);
  });
});

describe('effectiveImportance (EM14)', () => {
  it('with commitments on, importance is what is stored', () => {
    for (const value of [null, 'notImportant', 'important', 'committed'] as Importance[]) {
      expect(effectiveImportance(value, true)).toBe(value);
    }
  });

  it('with commitments off, committed reads as important and nothing else changes', () => {
    expect(effectiveImportance('committed', false)).toBe('important');
    expect(effectiveImportance('important', false)).toBe('important');
    expect(effectiveImportance('notImportant', false)).toBe('notImportant');
    expect(effectiveImportance(null, false)).toBeNull();
  });

  it('a committed item lands in the same quadrant either way, but only sorts first when on', () => {
    const items = [task('a', { order: 'a0' }), task('b', { order: 'a1', deadline: now })];
    const stored: Record<string, Importance> = { a: 'important', b: 'committed' };
    const view = (on: boolean) =>
      groupIntoCells(items, id => effectiveImportance(stored[id] ?? null, on), now);

    expect(view(true).schedule.map(i => i.id)).toEqual(['a']);
    expect(view(true).do.map(i => i.id)).toEqual(['b']);
    expect(view(false).do.map(i => i.id)).toEqual(['b']);

    const sameCell = [task('a', { order: 'a0' }), task('c', { order: 'a1' })];
    const storedSame: Record<string, Importance> = { a: 'important', c: 'committed' };
    const cell = (on: boolean) =>
      groupIntoCells(
        sameCell,
        id => effectiveImportance(storedSame[id] ?? null, on),
        now
      ).schedule.map(i => i.id);
    expect(cell(true)).toEqual(['c', 'a']);
    expect(cell(false)).toEqual(['a', 'c']);
  });
});
