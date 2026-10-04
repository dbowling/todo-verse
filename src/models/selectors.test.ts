import { addDays, endOfDay, startOfDay, subDays } from 'date-fns';
import { describe, expect, it } from 'vitest';
import type { Importance, Task, UrgencyWindow } from './types';
import {
  cellFor,
  createMatrixCellsSelector,
  effectiveImportance,
  isUrgent,
  matrixCells,
  urgencyCutoff
} from './selectors';

// E4 (VIEWS_SPEC.md §2.1, EM1/EM2): urgency is derived from `deadline` and the end of today.
const now = new Date(2026, 8, 28, 10, 30);

const WINDOWS: UrgencyWindow[] = [1, 2, 3, 7];

describe('isUrgent (EM1, EM2, PREFERENCES PR3)', () => {
  it.each(WINDOWS)('window %i: no deadline is never urgent', window => {
    expect(isUrgent({ deadline: null }, now, window)).toBe(false);
  });

  it.each(WINDOWS)('window %i: overdue is always urgent', window => {
    expect(isUrgent({ deadline: subDays(now, 4) }, now, window)).toBe(true);
    expect(isUrgent({ deadline: subDays(startOfDay(now), 1) }, now, window)).toBe(true);
  });

  it.each(WINDOWS)('window %i: any time today is urgent', window => {
    expect(isUrgent({ deadline: startOfDay(now) }, now, window)).toBe(true);
    expect(isUrgent({ deadline: now }, now, window)).toBe(true);
    expect(isUrgent({ deadline: endOfDay(now) }, now, window)).toBe(true);
  });

  // Today is day 1: the window ends at the end of day N and day N + 1 is not urgent, at every window.
  it.each(WINDOWS)(
    'window %i: urgent through the end of day %i, not from the start of the next',
    window => {
      const lastDay = addDays(now, window - 1);
      expect(isUrgent({ deadline: startOfDay(lastDay) }, now, window)).toBe(true);
      expect(isUrgent({ deadline: endOfDay(lastDay) }, now, window)).toBe(true);
      expect(isUrgent({ deadline: startOfDay(addDays(lastDay, 1)) }, now, window)).toBe(false);
      expect(isUrgent({ deadline: addDays(now, 30) }, now, window)).toBe(false);
    }
  );

  it('window 1 is the original rule: tomorrow is not urgent, and moves with `now`', () => {
    const tomorrow = startOfDay(addDays(now, 1));
    expect(isUrgent({ deadline: tomorrow }, now, 1)).toBe(false);
    expect(isUrgent({ deadline: tomorrow }, addDays(now, 1), 1)).toBe(true);
  });

  it('urgencyCutoff is the end of day N', () => {
    expect(urgencyCutoff(now, 1)).toEqual(endOfDay(now));
    expect(urgencyCutoff(now, 7)).toEqual(endOfDay(addDays(now, 6)));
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
      expect(matrixCells(items, at, true, 1).schedule.map(item => item.id)).toEqual([
        'b',
        'c',
        'a'
      ]);
    });

    it('sorts by the urgency of each deadline: today is Do, later is Schedule', () => {
      const items = [
        task('a', { importance: 'important', deadline: at }),
        task('b', { importance: 'important', deadline: addDays(at, 3) }),
        task('c', { importance: 'notImportant', deadline: subDays(at, 1) }),
        task('d', { importance: 'notImportant' })
      ];
      const cells = matrixCells(items, at, true, 1);
      expect(cells.do.map(i => i.id)).toEqual(['a']);
      expect(cells.schedule.map(i => i.id)).toEqual(['b']);
      expect(cells.delegate.map(i => i.id)).toEqual(['c']);
      expect(cells.eliminate.map(i => i.id)).toEqual(['d']);
    });

    it('leaves undecided items in the tray whatever their deadline', () => {
      const items = [task('a', { deadline: at }), task('b')];
      const cells = matrixCells(items, at, true, 1);
      expect(cells.unsorted.map(item => item.id)).toEqual(['a', 'b']);
      expect(cells.do).toHaveLength(0);
    });

    it('EM14: a committed item lands in the same quadrant either way, but only sorts first when on', () => {
      const items = [
        task('a', { order: 'a0', importance: 'important' }),
        task('c', { order: 'a1', importance: 'committed' })
      ];
      expect(matrixCells(items, at, true, 1).schedule.map(i => i.id)).toEqual(['c', 'a']);
      expect(matrixCells(items, at, false, 1).schedule.map(i => i.id)).toEqual(['a', 'c']);

      const urgent = [task('b', { importance: 'committed', deadline: at })];
      expect(matrixCells(urgent, at, true, 1).do.map(i => i.id)).toEqual(['b']);
      expect(matrixCells(urgent, at, false, 1).do.map(i => i.id)).toEqual(['b']);
    });
  });

  describe('createMatrixCellsSelector', () => {
    it('returns the same cells for the same items, day and flag, even in a new array', () => {
      const items = [task('a', { importance: 'important' }), task('b')];
      const select = createMatrixCellsSelector();
      const first = select(items, at, true, 1);
      expect(select([...items], new Date(at.getTime() + 60_000), true, 1)).toBe(first);
    });

    it('recomputes when an item changes, the flag flips or the day passes', () => {
      const items = [task('a', { importance: 'important', deadline: endOfDay(at) })];
      const select = createMatrixCellsSelector();
      const first = select(items, at, true, 1);
      expect(select([{ ...items[0], importance: 'notImportant' }], at, true, 1)).not.toBe(first);
      expect(select(items, at, false, 1)).not.toBe(first);
      const tomorrow = addDays(at, 1);
      expect(select(items, tomorrow, false, 1).do).toHaveLength(1);
      expect(select(items, tomorrow, false, 1).do[0].id).toBe('a');
    });
  });

  describe('urgency window', () => {
    const inTwoDays = task('a', { importance: 'important', deadline: endOfDay(addDays(at, 2)) });

    it('moves an item between quadrants as the window changes', () => {
      expect(matrixCells([inTwoDays], at, true, 1).schedule).toHaveLength(1);
      expect(matrixCells([inTwoDays], at, true, 2).schedule).toHaveLength(1);
      expect(matrixCells([inTwoDays], at, true, 3).do).toHaveLength(1);
      expect(matrixCells([inTwoDays], at, true, 7).do).toHaveLength(1);
    });

    it('the memoized selector recomputes when the window changes', () => {
      const items = [inTwoDays];
      const select = createMatrixCellsSelector();
      const first = select(items, at, true, 1);
      expect(select(items, at, true, 1)).toBe(first);
      const wider = select(items, at, true, 3);
      expect(wider).not.toBe(first);
      expect(wider.do).toHaveLength(1);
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
