// Fractional-indexing order keys, replacing the plain-integer `order` field so two offline devices can
// insert/reorder items between each other's writes without a central counter and without rewriting every
// row on each reorder. Keys are short ASCII strings (`fractional-indexing`'s default A-Z/a-z alphabet)
// that MUST be compared with plain `<`/`>` — never `localeCompare`, which does not agree with the
// alphabet's byte order in every locale.

import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

export interface Ordered {
  id: string;
  order: string;
}

/** Comparator for `Array#sort`: orders by `order` (plain string compare), tie-breaking by `id` so two
 * items that raced to the same key (two devices creating a key concurrently) still sort deterministically
 * instead of flapping between renders. */
export function compareOrder(a: Ordered, b: Ordered): number {
  if (a.order < b.order) return -1;
  if (a.order > b.order) return 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

export function sortByOrder<T extends Ordered>(items: T[]): T[] {
  return [...items].sort(compareOrder);
}

/**
 * `n` fresh keys sorting strictly between `prevKey` and `nextKey` (either may be `null` for "no lower"/
 * "no upper" bound), in order — the general form `keyAfterLast` (`nextKey: null`, `n: 1`) is a special
 * case of. Used by `moveToColumn` (K5, KB16) to place a positioned board drop's moved items between the
 * two neighbours at the drop point, keeping several dragged ids' relative order.
 */
export function keysBetween(prevKey: string | null, nextKey: string | null, n: number): string[] {
  if (n <= 0) {
    return [];
  }
  return generateNKeysBetween(prevKey, nextKey, n);
}

/** A key that sorts after every item in `items` (for appending a new/moved item to the end of a list). */
export function keyAfterLast(items: Ordered[]): string {
  const maxKey = items.reduce<string | null>(
    (max, item) => (max === null || item.order > max ? item.order : max),
    null
  );
  return generateKeyBetween(maxKey ?? null, null);
}

export interface OrderChange {
  id: string;
  order: string;
}

/**
 * Given `orderedItems` in the desired new order, returns the minimal set of `{ id, order }` patches
 * needed to make their `order` keys sort that way.
 *
 * Algorithm: find a longest strictly-increasing (by key string) subsequence of the current keys — those
 * items already sort correctly relative to each other, so they keep their keys untouched. Every other
 * item falls into a maximal run between two kept neighbours (or the start/end of the list), and each run
 * gets fresh keys generated between its neighbours' keys with `generateNKeysBetween`. A single drag (one
 * item moved) leaves n-1 items in the increasing subsequence, so it produces exactly one changed key.
 */
export function reorderKeys(orderedItems: Ordered[]): OrderChange[] {
  const n = orderedItems.length;
  if (n === 0) {
    return [];
  }

  const keys = orderedItems.map(item => item.order);

  // Patience-sorting O(n log n) longest strictly-increasing subsequence, tracking predecessors so we
  // can reconstruct which indices to keep.
  const predecessors = new Array<number>(n).fill(-1);
  const pileTops: number[] = []; // pileTops[k] = index of the smallest tail among increasing runs of length k+1

  for (let i = 0; i < n; i++) {
    const key = keys[i];
    let lo = 0;
    let hi = pileTops.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keys[pileTops[mid]] < key) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    if (lo > 0) {
      predecessors[i] = pileTops[lo - 1];
    }
    if (lo === pileTops.length) {
      pileTops.push(i);
    } else {
      pileTops[lo] = i;
    }
  }

  const keptIndices = new Set<number>();
  let cursor = pileTops.length > 0 ? pileTops[pileTops.length - 1] : -1;
  while (cursor !== -1) {
    keptIndices.add(cursor);
    cursor = predecessors[cursor];
  }

  const changes: OrderChange[] = [];
  let i = 0;
  while (i < n) {
    if (keptIndices.has(i)) {
      i++;
      continue;
    }

    const runStart = i;
    while (i < n && !keptIndices.has(i)) {
      i++;
    }
    const runLength = i - runStart;
    const prevKey = runStart > 0 ? orderedItems[runStart - 1].order : null;
    const nextKey = i < n ? orderedItems[i].order : null;
    const newKeys = generateNKeysBetween(prevKey, nextKey, runLength);

    for (let j = 0; j < runLength; j++) {
      changes.push({ id: orderedItems[runStart + j].id, order: newKeys[j] });
    }
  }

  return changes;
}
