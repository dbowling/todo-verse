import { describe, expect, it } from 'vitest';
import { isCommitment, isCommittedWithoutDeadline, sortCommittedFirst } from './commitmentsModel';
import type { Importance } from '../EisenhowerMatrix/matrixModel';

const due = new Date(2026, 8, 30);
const item = (id: string, deadline: Date | null = due) => ({ id, deadline });
const importanceOf =
  (map: Record<string, Importance>) =>
  (id: string): Importance =>
    map[id] ?? null;

describe('isCommitment', () => {
  it('needs both the committed importance and a deadline', () => {
    const of = importanceOf({ a: 'committed', b: 'committed', c: 'important' });
    expect(isCommitment(item('a'), of)).toBe(true);
    expect(isCommitment(item('b', null), of)).toBe(false);
    expect(isCommitment(item('c'), of)).toBe(false);
    expect(isCommitment(item('d'), of)).toBe(false);
  });
});

describe('isCommittedWithoutDeadline', () => {
  it('flags only a committed item that lost its deadline', () => {
    const of = importanceOf({ a: 'committed', b: 'committed' });
    expect(isCommittedWithoutDeadline(item('a', null), of)).toBe(true);
    expect(isCommittedWithoutDeadline(item('b'), of)).toBe(false);
    expect(isCommittedWithoutDeadline(item('c', null), of)).toBe(false);
  });
});

describe('sortCommittedFirst', () => {
  it('puts commitments first and keeps the given order inside each group', () => {
    const items = [item('a'), item('b'), item('c'), item('d'), item('e', null)];
    const of = importanceOf({ c: 'committed', e: 'committed', a: 'important', d: 'committed' });
    expect(sortCommittedFirst(items, of).map(i => i.id)).toEqual(['c', 'd', 'a', 'b', 'e']);
  });

  it('returns the same array when nothing is committed', () => {
    const items = [item('a'), item('b')];
    expect(sortCommittedFirst(items, importanceOf({}))).toBe(items);
  });

  it('does not mutate its input', () => {
    const items = [item('a'), item('b')];
    sortCommittedFirst(items, importanceOf({ b: 'committed' }));
    expect(items.map(i => i.id)).toEqual(['a', 'b']);
  });
});
