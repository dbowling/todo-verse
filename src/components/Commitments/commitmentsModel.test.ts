import { describe, expect, it } from 'vitest';
import { isCommitment, isCommittedWithoutDeadline, sortCommittedFirst } from './commitmentsModel';
import type { Importance } from '../../models/types';

const due = new Date(2026, 8, 30);
const item = (id: string, importance: Importance, deadline: Date | null = due) => ({
  id,
  importance,
  deadline
});

describe('isCommitment', () => {
  it('needs both the committed importance and a deadline', () => {
    expect(isCommitment(item('a', 'committed'))).toBe(true);
    expect(isCommitment(item('b', 'committed', null))).toBe(false);
    expect(isCommitment(item('c', 'important'))).toBe(false);
    expect(isCommitment(item('d', null))).toBe(false);
  });
});

describe('isCommittedWithoutDeadline', () => {
  it('flags only a committed item that lost its deadline', () => {
    expect(isCommittedWithoutDeadline(item('a', 'committed', null))).toBe(true);
    expect(isCommittedWithoutDeadline(item('b', 'committed'))).toBe(false);
    expect(isCommittedWithoutDeadline(item('c', null, null))).toBe(false);
  });
});

describe('sortCommittedFirst', () => {
  it('puts commitments first and keeps the given order inside each group', () => {
    const items = [
      item('a', 'important'),
      item('b', null),
      item('c', 'committed'),
      item('d', 'committed'),
      item('e', 'committed', null)
    ];
    expect(sortCommittedFirst(items).map(i => i.id)).toEqual(['c', 'd', 'a', 'b', 'e']);
  });

  it('returns the same array when nothing is committed', () => {
    const items = [item('a', null), item('b', 'important')];
    expect(sortCommittedFirst(items)).toBe(items);
  });

  it('does not mutate its input', () => {
    const items = [item('a', null), item('b', 'committed')];
    sortCommittedFirst(items);
    expect(items.map(i => i.id)).toEqual(['a', 'b']);
  });
});
