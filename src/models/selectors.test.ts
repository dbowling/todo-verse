import { addDays, endOfDay, startOfDay, subDays } from 'date-fns';
import { describe, expect, it } from 'vitest';
import type { Importance, Task } from './types';
import {
  cellFor,
  createMatrixCellsSelector,
  effectiveImportance,
  isUrgent,
  matrixCells
} from './selectors';

// E4 (VIEWS_SPEC.md §2.1, EM1/EM2): urgency is derived from `deadline` and the end of today.
const now = new Date(2026, 8, 28, 10, 30);

describe('isUrgent (EM1, EM2)', () => {
  it('is false without a deadline', () => {
    expect(isUrgent({ deadline: null }, now)).toBe(false);
  });

  it('is true for a deadline today, at any time of day', () => {
    expect(isUrgent({ deadline: startOfDay(now) }, now)).toBe(true);
    expect(isUrgent({ deadline: now }, now)).toBe(true);
    expect(isUrgent({ deadline: endOfDay(now) }, now)).toBe(true);
  });

  it('is true for overdue deadlines', () => {
    expect(isUrgent({ deadline: subDays(now, 4) }, now)).toBe(true);
    expect(isUrgent({ deadline: subDays(startOfDay(now), 1) }, now)).toBe(true);
  });

  it('is false from the start of tomorrow on (the window ends with today)', () => {
    expect(isUrgent({ deadline: startOfDay(addDays(now, 1)) }, now)).toBe(false);
    expect(isUrgent({ deadline: addDays(now, 30) }, now)).toBe(false);
  });

  it('moves with `now`: tomorrow is urgent once tomorrow is today', () => {
    const tomorrow = startOfDay(addDays(now, 1));
    expect(isUrgent({ deadline: tomorrow }, now)).toBe(false);
    expect(isUrgent({ deadline: tomorrow }, addDays(now, 1))).toBe(true);
  });
});

// E6 (VIEWS_SPEC.md §2.3): quadrants and the tray, from the items' own importance.
describe('matrix selectors (E6)', () => {
  const at = new Date(2026, 8, 28, 10, 30);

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
      importance: null,
      createdAt: at,
      tagIds: [],
      subtasks: [],
      isInbox: false,
      projectId: null,
      ...patch
    };
  }

  describe('cellFor', () => {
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

  describe('matrixCells', () => {
    it('puts committed items first, then orders by the order key', () => {
      const items = [
        task('a', { order: 'a2', importance: 'important' }),
        task('b', { order: 'a3', importance: 'committed' }),
        task('c', { order: 'a1', importance: 'important' })
      ];
      expect(matrixCells(items, at, true).schedule.map(item => item.id)).toEqual(['b', 'c', 'a']);
    });

    it('sorts by the urgency of each deadline: today is Do, later is Schedule', () => {
      const items = [
        task('a', { importance: 'important', deadline: at }),
        task('b', { importance: 'important', deadline: addDays(at, 3) }),
        task('c', { importance: 'notImportant', deadline: subDays(at, 1) }),
        task('d', { importance: 'notImportant' })
      ];
      const cells = matrixCells(items, at, true);
      expect(cells.do.map(i => i.id)).toEqual(['a']);
      expect(cells.schedule.map(i => i.id)).toEqual(['b']);
      expect(cells.delegate.map(i => i.id)).toEqual(['c']);
      expect(cells.eliminate.map(i => i.id)).toEqual(['d']);
    });

    it('leaves undecided items in the tray whatever their deadline', () => {
      const items = [task('a', { deadline: at }), task('b')];
      const cells = matrixCells(items, at, true);
      expect(cells.unsorted.map(item => item.id)).toEqual(['a', 'b']);
      expect(cells.do).toHaveLength(0);
    });

    it('EM14: a committed item lands in the same quadrant either way, but only sorts first when on', () => {
      const items = [
        task('a', { order: 'a0', importance: 'important' }),
        task('c', { order: 'a1', importance: 'committed' })
      ];
      expect(matrixCells(items, at, true).schedule.map(i => i.id)).toEqual(['c', 'a']);
      expect(matrixCells(items, at, false).schedule.map(i => i.id)).toEqual(['a', 'c']);

      const urgent = [task('b', { importance: 'committed', deadline: at })];
      expect(matrixCells(urgent, at, true).do.map(i => i.id)).toEqual(['b']);
      expect(matrixCells(urgent, at, false).do.map(i => i.id)).toEqual(['b']);
    });
  });

  describe('createMatrixCellsSelector', () => {
    it('returns the same cells for the same items, day and flag, even in a new array', () => {
      const items = [task('a', { importance: 'important' }), task('b')];
      const select = createMatrixCellsSelector();
      const first = select(items, at, true);
      expect(select([...items], new Date(at.getTime() + 60_000), true)).toBe(first);
    });

    it('recomputes when an item changes, the flag flips or the day passes', () => {
      const items = [task('a', { importance: 'important', deadline: endOfDay(at) })];
      const select = createMatrixCellsSelector();
      const first = select(items, at, true);
      expect(select([{ ...items[0], importance: 'notImportant' }], at, true)).not.toBe(first);
      expect(select(items, at, false)).not.toBe(first);
      const tomorrow = addDays(at, 1);
      expect(select(items, tomorrow, false).do).toHaveLength(1);
      expect(select(items, tomorrow, false).do[0].id).toBe('a');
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
  });
});
