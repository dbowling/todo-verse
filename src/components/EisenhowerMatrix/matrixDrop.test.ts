import { addDays, startOfDay } from 'date-fns';
import { describe, expect, it } from 'vitest';
import type { Task, UrgencyWindow } from '../../models/types';
import { dropChanges, isEmptyPlan, planMatrixDrop } from './matrixDrop';
import type { Importance } from './matrixModel';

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

// The plan reads each item's own importance (E6); the tests describe it as a map, stamped onto the items.
function planFor(
  items: Task[],
  to: Parameters<typeof planMatrixDrop>[1],
  importance: Record<string, Importance>,
  at: Date,
  commitmentsOn = true,
  urgencyWindow: UrgencyWindow = 1
) {
  return planMatrixDrop(
    items.map(item => ({ ...item, importance: importance[item.id] ?? null })),
    to,
    at,
    commitmentsOn,
    urgencyWindow
  );
}

describe('planMatrixDrop (VIEWS_SPEC.md §2.4)', () => {
  it('into Important: sets important on undecided and not-important items', () => {
    const plan = planFor([task('a'), task('b')], 'schedule', { b: 'notImportant' }, now);
    expect(plan.importance).toEqual({ a: 'important', b: 'important' });
    expect(plan.deadline).toBeNull();
    expect(plan.uncommitIds).toEqual([]);
  });

  it('into Important: leaves important and committed items unchanged', () => {
    const plan = planFor(
      [task('a', later), task('b', later)],
      'schedule',
      { a: 'important', b: 'committed' },
      now
    );
    expect(isEmptyPlan(plan)).toBe(true);
  });

  it('into Not important: sets notImportant, and a committed item asks first', () => {
    const plain = planFor([task('a', later)], 'eliminate', { a: 'important' }, now);
    expect(plain.importance).toEqual({ a: 'notImportant' });
    expect(plain.uncommitIds).toEqual([]);

    const committed = planFor([task('a', later)], 'eliminate', { a: 'committed' }, now);
    expect(committed.importance).toEqual({ a: 'notImportant' });
    expect(committed.uncommitIds).toEqual(['a']);
  });

  it('into an Urgent quadrant while not urgent: asks for a deadline, importance changes with it', () => {
    const plan = planFor([task('a'), task('b', today)], 'do', {}, now);
    expect(plan.deadline).toEqual({ kind: 'urgent', ids: ['a'] });
    expect(plan.importance).toEqual({ a: 'important', b: 'important' });
  });

  it('into an Urgent quadrant while already urgent: no deadline prompt', () => {
    const plan = planFor([task('a', today)], 'delegate', { a: 'important' }, now);
    expect(plan.deadline).toBeNull();
    expect(plan.importance).toEqual({ a: 'notImportant' });
  });

  it('reads the urgency window: due in 2 days is urgent with window 3, so no deadline prompt into Do', () => {
    const inTwo = task('a', addDays(today, 2));
    expect(planFor([inTwo], 'do', { a: 'important' }, now, true, 1).deadline).toEqual({
      kind: 'urgent',
      ids: ['a']
    });
    expect(planFor([inTwo], 'do', { a: 'important' }, now, true, 3).deadline).toBeNull();
    expect(planFor([inTwo], 'schedule', { a: 'important' }, now, true, 3).deadline).toEqual({
      kind: 'later',
      ids: ['a'],
      canClear: true
    });
  });

  it('out of Urgent into Not urgent: asks for a later date or to clear it', () => {
    const plan = planFor([task('a', today)], 'schedule', { a: 'important' }, now);
    expect(plan.deadline).toEqual({ kind: 'later', ids: ['a'], canClear: true });
    expect(isEmptyPlan(plan)).toBe(false);
  });

  it('clearing is refused while the item stays committed', () => {
    const plan = planFor([task('a', today)], 'schedule', { a: 'committed' }, now);
    expect(plan.deadline).toEqual({ kind: 'later', ids: ['a'], canClear: false });
  });

  it('clearing is allowed when the same drop uncommits the item', () => {
    const plan = planFor([task('a', today)], 'eliminate', { a: 'committed' }, now);
    expect(plan.uncommitIds).toEqual(['a']);
    expect(plan.deadline).toEqual({ kind: 'later', ids: ['a'], canClear: true });
    expect(plan.importance).toEqual({ a: 'notImportant' });
  });

  it('into Unsorted: importance goes back to null, the deadline is untouched', () => {
    const plan = planFor(
      [task('a', today), task('b')],
      'unsorted',
      { a: 'committed', b: 'important' },
      now
    );
    expect(plan.importance).toEqual({ a: null, b: null });
    expect(plan.deadline).toBeNull();
  });

  it('into Unsorted: a committed item asks first, since this uncommits it', () => {
    const plan = planFor(
      [task('a', today), task('b')],
      'unsorted',
      { a: 'committed', b: 'important' },
      now
    );
    expect(plan.uncommitIds).toEqual(['a']);
  });

  it('into Unsorted from Unsorted is nothing', () => {
    expect(isEmptyPlan(planFor([task('a')], 'unsorted', {}, now))).toBe(true);
  });

  it('EM14: with commitments off a stored committed item drops without an uncommit question', () => {
    for (const to of ['eliminate', 'unsorted'] as const) {
      const result = planFor([task('a', later)], to, { a: 'committed' }, now, false);
      expect(result.uncommitIds).toEqual([]);
      expect(result.importance).toEqual({ a: to === 'unsorted' ? null : 'notImportant' });
    }
  });
});

describe('dropChanges: a drop is one change per item (E6, §2.4)', () => {
  it('carries importance and the picked deadline together for one item', () => {
    const result = planFor([task('a')], 'do', {}, now);
    expect(dropChanges(result, { deadline: today })).toEqual([
      { id: 'a', importance: 'important', deadline: today }
    ]);
  });

  it('an item whose importance is unchanged still gets the deadline, alone', () => {
    const result = planFor([task('a', later)], 'do', { a: 'important' }, now);
    expect(result.importance).toEqual({});
    expect(dropChanges(result, { deadline: today })).toEqual([{ id: 'a', deadline: today }]);
  });

  it('a removed deadline (uncommit question) is null next to the new importance, once', () => {
    const result = planFor(
      [task('a', today), task('b', today)],
      'eliminate',
      { a: 'committed', b: 'important' },
      now
    );
    expect(result.deadline).toMatchObject({ kind: 'later', ids: ['a', 'b'] });
    // The user answered "Remove deadline" for the committed item and picked a later date for the other.
    expect(dropChanges(result, { deadline: later, removedIds: ['a'] })).toEqual([
      { id: 'a', importance: 'notImportant', deadline: null },
      { id: 'b', importance: 'notImportant', deadline: later }
    ]);
  });

  it('clearing the deadline is a null, not "unchanged"; Unsorted leaves the deadline alone', () => {
    const cleared = planFor([task('a', today)], 'schedule', { a: 'important' }, now);
    expect(dropChanges(cleared, { deadline: null })).toEqual([{ id: 'a', deadline: null }]);

    const unsorted = planFor([task('a', today)], 'unsorted', { a: 'important' }, now);
    expect(dropChanges(unsorted)).toEqual([{ id: 'a', importance: null }]);
  });

  it('is empty when nothing changes', () => {
    expect(dropChanges(planFor([task('a')], 'unsorted', {}, now))).toEqual([]);
  });
});
