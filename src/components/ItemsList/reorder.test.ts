import { describe, expect, it } from 'vitest';
import { planReorder } from './reorder';

// E5: committed-first lists keep a drag inside its group.
const ids = ['c1', 'c2', 'a', 'b', 'd'];
const groups = new Map<string, unknown>([
  ['c1', true],
  ['c2', true],
  ['a', false],
  ['b', false],
  ['d', false]
]);

describe('planReorder', () => {
  it('reorders the whole list when there are no groups', () => {
    expect(planReorder(ids, 'd', 'c1')).toEqual(['d', 'c1', 'c2', 'a', 'b']);
  });

  it('reorders inside a group, passing only that group so one order key changes', () => {
    expect(planReorder(ids, 'd', 'a', groups)).toEqual(['d', 'a', 'b']);
    expect(planReorder(ids, 'c2', 'c1', groups)).toEqual(['c2', 'c1']);
  });

  it('refuses a drop among the other group, both ways', () => {
    expect(planReorder(ids, 'a', 'c1', groups)).toBeNull();
    expect(planReorder(ids, 'c1', 'b', groups)).toBeNull();
  });

  it('refuses ids that are not in the list', () => {
    expect(planReorder(ids, 'a', 'zzz', groups)).toBeNull();
    expect(planReorder(ids, 'zzz', 'a')).toBeNull();
  });
});
