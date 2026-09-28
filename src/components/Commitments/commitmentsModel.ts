// E1/E5 (VIEWS_SPEC.md §2.5, EM5): the pure half of commitments. Everything reads `item.importance`
// straight from the store (E5). EM14 is the caller's job: with `item.commitments` off, `useCommitments`
// never asks these functions about a committed item (and the matrix feeds them `effectiveImportance`).

import type { Item } from '../../models/types';

type Committable = Pick<Item, 'importance' | 'deadline'>;

/** §2.2: committed **and** has a deadline. A committed item without one (possible after a concurrent edit
 * on another device) is treated as `important`: no badge, and it does not sort first. */
export function isCommitment(item: Committable): boolean {
  return item.importance === 'committed' && item.deadline !== null;
}

/** §2.2: marked committed but the deadline is gone — the detail view says so. */
export function isCommittedWithoutDeadline(item: Committable): boolean {
  return item.importance === 'committed' && item.deadline === null;
}

/** EM5: committed items first, then the order the caller already gave (stable). Returns `items` itself
 * when nothing is committed. */
export function sortCommittedFirst<T extends Committable>(items: T[]): T[] {
  const committed: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    (isCommitment(item) ? committed : rest).push(item);
  }
  return committed.length === 0 ? items : [...committed, ...rest];
}

/** What the uncommit dialog calls an item: its name, or its kind's placeholder while it has none. */
export function uncommitDisplayName(item: Pick<Item, 'name' | 'kind'>): string {
  return item.name || (item.kind === 'project' ? 'New project' : 'New To-Do');
}
