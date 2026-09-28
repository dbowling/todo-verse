import { addDays, startOfDay } from 'date-fns';
import { describe, expect, it } from 'vitest';
import type { Task } from '../../models/types';
import { isEmptyPlan, planMatrixDrop } from './matrixDrop';
import { effectiveImportance, type Importance } from './matrixModel';

const now = new Date(2026, 8, 28, 10, 30);
const today = startOfDay(now);
const later = addDays(today, 5);

function task(id: string, deadline: Date | null = null): Task {
  return {
    id,
    kind: 'task',
    name: id,
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    importance: null,
    createdAt: now,
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null
  };
}

const importanceOf = (map: Record<string, Importance>) => (id: string) => map[id] ?? null;

describe('planMatrixDrop (VIEWS_SPEC.md §2.4)', () => {
  it('into Important: sets important on undecided and not-important items', () => {
    const plan = planMatrixDrop(
      [task('a'), task('b')],
      'schedule',
      importanceOf({ b: 'notImportant' }),
      now
    );
    expect(plan.importance).toEqual({ a: 'important', b: 'important' });
    expect(plan.deadline).toBeNull();
    expect(plan.uncommitIds).toEqual([]);
  });

  it('into Important: leaves important and committed items unchanged', () => {
    const plan = planMatrixDrop(
      [task('a', later), task('b', later)],
      'schedule',
      importanceOf({ a: 'important', b: 'committed' }),
      now
    );
    expect(isEmptyPlan(plan)).toBe(true);
  });

  it('into Not important: sets notImportant, and a committed item asks first', () => {
    const plain = planMatrixDrop(
      [task('a', later)],
      'eliminate',
      importanceOf({ a: 'important' }),
      now
    );
    expect(plain.importance).toEqual({ a: 'notImportant' });
    expect(plain.uncommitIds).toEqual([]);

    const committed = planMatrixDrop(
      [task('a', later)],
      'eliminate',
      importanceOf({ a: 'committed' }),
      now
    );
    expect(committed.importance).toEqual({ a: 'notImportant' });
    expect(committed.uncommitIds).toEqual(['a']);
  });

  it('into an Urgent quadrant while not urgent: asks for a deadline, importance changes with it', () => {
    const plan = planMatrixDrop([task('a'), task('b', today)], 'do', importanceOf({}), now);
    expect(plan.deadline).toEqual({ kind: 'urgent', ids: ['a'] });
    expect(plan.importance).toEqual({ a: 'important', b: 'important' });
  });

  it('into an Urgent quadrant while already urgent: no deadline prompt', () => {
    const plan = planMatrixDrop(
      [task('a', today)],
      'delegate',
      importanceOf({ a: 'important' }),
      now
    );
    expect(plan.deadline).toBeNull();
    expect(plan.importance).toEqual({ a: 'notImportant' });
  });

  it('out of Urgent into Not urgent: asks for a later date or to clear it', () => {
    const plan = planMatrixDrop(
      [task('a', today)],
      'schedule',
      importanceOf({ a: 'important' }),
      now
    );
    expect(plan.deadline).toEqual({ kind: 'later', ids: ['a'], canClear: true });
    expect(isEmptyPlan(plan)).toBe(false);
  });

  it('clearing is refused while the item stays committed', () => {
    const plan = planMatrixDrop(
      [task('a', today)],
      'schedule',
      importanceOf({ a: 'committed' }),
      now
    );
    expect(plan.deadline).toEqual({ kind: 'later', ids: ['a'], canClear: false });
  });

  it('clearing is allowed when the same drop uncommits the item', () => {
    const plan = planMatrixDrop(
      [task('a', today)],
      'eliminate',
      importanceOf({ a: 'committed' }),
      now
    );
    expect(plan.uncommitIds).toEqual(['a']);
    expect(plan.deadline).toEqual({ kind: 'later', ids: ['a'], canClear: true });
    expect(plan.importance).toEqual({ a: 'notImportant' });
  });

  it('into Unsorted: importance goes back to null, the deadline is untouched', () => {
    const plan = planMatrixDrop(
      [task('a', today), task('b')],
      'unsorted',
      importanceOf({ a: 'committed', b: 'important' }),
      now
    );
    expect(plan.importance).toEqual({ a: null, b: null });
    expect(plan.deadline).toBeNull();
  });

  it('into Unsorted: a committed item asks first, since this uncommits it', () => {
    const plan = planMatrixDrop(
      [task('a', today), task('b')],
      'unsorted',
      importanceOf({ a: 'committed', b: 'important' }),
      now
    );
    expect(plan.uncommitIds).toEqual(['a']);
  });

  it('into Unsorted from Unsorted is nothing', () => {
    expect(isEmptyPlan(planMatrixDrop([task('a')], 'unsorted', importanceOf({}), now))).toBe(true);
  });

  it('EM14: with commitments off a stored committed item drops without an uncommit question', () => {
    const off = (map: Record<string, Importance>) => (id: string) =>
      effectiveImportance(map[id] ?? null, false);
    for (const to of ['eliminate', 'unsorted'] as const) {
      const plan = planMatrixDrop([task('a', later)], to, off({ a: 'committed' }), now);
      expect(plan.uncommitIds).toEqual([]);
      expect(plan.importance).toEqual({ a: to === 'unsorted' ? null : 'notImportant' });
    }
  });
});
