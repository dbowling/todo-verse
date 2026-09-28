import { describe, expect, it } from 'vitest';
import {
  compareOrder,
  keyAfterLast,
  keysBetween,
  reorderKeys,
  sortByOrder,
  type Ordered
} from './order';

function items(...orders: string[]): Ordered[] {
  return orders.map((order, index) => ({ id: `id-${index}`, order }));
}

function applyChanges(
  originalItems: Ordered[],
  changes: { id: string; order: string }[]
): Ordered[] {
  const byId = new Map(originalItems.map(item => [item.id, item.order]));
  for (const change of changes) {
    byId.set(change.id, change.order);
  }
  return originalItems.map(item => ({ id: item.id, order: byId.get(item.id)! }));
}

function isStrictlyIncreasing(orderedItems: Ordered[]): boolean {
  for (let i = 1; i < orderedItems.length; i++) {
    if (!(orderedItems[i - 1].order < orderedItems[i].order)) {
      return false;
    }
  }
  return true;
}

describe('reorderKeys', () => {
  it('produces exactly one change for a single move', () => {
    // a, b, c, d -> a, c, b, d (b and c swapped: one of them needs a new key)
    const current = items('a0', 'a1', 'a2', 'a3');
    const desired = [current[0], current[2], current[1], current[3]];

    const changes = reorderKeys(desired);

    expect(changes).toHaveLength(1);
    const result = sortByOrder(applyChanges(desired, changes));
    expect(result.map(item => item.id)).toEqual(desired.map(item => item.id));
  });

  it('moves an item to the front with one change', () => {
    const current = items('a0', 'a1', 'a2', 'a3');
    const desired = [current[3], current[0], current[1], current[2]];

    const changes = reorderKeys(desired);

    expect(changes).toHaveLength(1);
    expect(changes[0].id).toBe(current[3].id);
    const result = sortByOrder(applyChanges(desired, changes));
    expect(result.map(item => item.id)).toEqual(desired.map(item => item.id));
  });

  it('moves an item to the back with one change', () => {
    const current = items('a0', 'a1', 'a2', 'a3');
    const desired = [current[1], current[2], current[3], current[0]];

    const changes = reorderKeys(desired);

    expect(changes).toHaveLength(1);
    expect(changes[0].id).toBe(current[0].id);
    const result = sortByOrder(applyChanges(desired, changes));
    expect(result.map(item => item.id)).toEqual(desired.map(item => item.id));
  });

  it('yields a strictly increasing result for a full reverse', () => {
    const current = items('a0', 'a1', 'a2', 'a3', 'a4');
    const desired = [...current].reverse();

    const changes = reorderKeys(desired);
    const result = applyChanges(desired, changes);

    expect(isStrictlyIncreasing(result)).toBe(true);
    expect(sortByOrder(result).map(item => item.id)).toEqual(desired.map(item => item.id));
  });

  it('handles duplicate keys', () => {
    const duplicated: Ordered[] = [
      { id: 'x', order: 'a0' },
      { id: 'y', order: 'a0' },
      { id: 'z', order: 'a1' }
    ];

    const changes = reorderKeys(duplicated);
    const result = applyChanges(duplicated, changes);

    expect(isStrictlyIncreasing(result)).toBe(true);
  });

  it('returns no changes for an empty list', () => {
    expect(reorderKeys([])).toEqual([]);
  });

  it('returns no changes for a singleton list', () => {
    const single = items('a0');
    expect(reorderKeys(single)).toEqual([]);
  });
});

describe('compareOrder', () => {
  it('sorts by order first', () => {
    const a: Ordered = { id: 'b', order: 'a0' };
    const b: Ordered = { id: 'a', order: 'a1' };
    expect(compareOrder(a, b)).toBeLessThan(0);
  });

  it('breaks ties by id when order matches', () => {
    const a: Ordered = { id: 'a', order: 'a0' };
    const b: Ordered = { id: 'b', order: 'a0' };
    expect(compareOrder(a, b)).toBeLessThan(0);
    expect(compareOrder(b, a)).toBeGreaterThan(0);
    expect(compareOrder(a, a)).toBe(0);
  });
});

describe('keyAfterLast', () => {
  it('returns a key that sorts after every item', () => {
    const list = items('a0', 'a2', 'a1');
    const key = keyAfterLast(list);
    for (const item of list) {
      expect(key > item.order).toBe(true);
    }
  });

  it('returns a key for an empty list', () => {
    expect(typeof keyAfterLast([])).toBe('string');
  });
});

// K5 (VIEWS_SPEC.md §1.3/§1.10, KB16): `moveToColumn`'s positioned drop uses this to place several
// moved items between two neighbours in one pass.
describe('keysBetween', () => {
  it('returns n keys, in order, strictly between the two bounds', () => {
    const lower = keyAfterLast([]);
    const upper = keyAfterLast([{ id: 'x', order: lower }]);

    const keys = keysBetween(lower, upper, 3);

    expect(keys).toHaveLength(3);
    expect(lower < keys[0]).toBe(true);
    expect(keys[0] < keys[1]).toBe(true);
    expect(keys[1] < keys[2]).toBe(true);
    expect(keys[2] < upper).toBe(true);
  });

  it('treats a null bound as unbounded', () => {
    const keys = keysBetween(null, null, 2);
    expect(keys).toHaveLength(2);
    expect(keys[0] < keys[1]).toBe(true);
  });

  it('returns an empty array for n <= 0', () => {
    expect(keysBetween(null, null, 0)).toEqual([]);
    expect(keysBetween(null, null, -1)).toEqual([]);
  });
});
