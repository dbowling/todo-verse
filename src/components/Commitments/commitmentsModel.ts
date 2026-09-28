// E1 (VIEWS_SPEC.md §2.5, EM5): the pure half of the commitments mockup. `importance` is not in the data
// model until E4, so everything takes it as an argument (`importanceOf`), fed by the mock importance
// context (EM13). When E4 lands, `importanceOf(id)` becomes `item.importance`.

import type { Item } from '../../models/types';
import type { Importance } from '../EisenhowerMatrix/matrixModel';

/** §2.2: committed **and** has a deadline. A committed item without one (possible after a concurrent edit
 * on another device) is treated as `important`: no badge, and it does not sort first. */
export function isCommitment(
  item: Pick<Item, 'id' | 'deadline'>,
  importanceOf: (id: string) => Importance
): boolean {
  return importanceOf(item.id) === 'committed' && item.deadline !== null;
}

/** §2.2: marked committed but the deadline is gone — the detail view says so. */
export function isCommittedWithoutDeadline(
  item: Pick<Item, 'id' | 'deadline'>,
  importanceOf: (id: string) => Importance
): boolean {
  return importanceOf(item.id) === 'committed' && item.deadline === null;
}

/** EM5: committed items first, then the order the caller already gave (stable — `Array#sort` is). */
export function sortCommittedFirst<T extends Pick<Item, 'id' | 'deadline'>>(
  items: T[],
  importanceOf: (id: string) => Importance
): T[] {
  const committed: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    (isCommitment(item, importanceOf) ? committed : rest).push(item);
  }
  return committed.length === 0 ? items : [...committed, ...rest];
}

/** What the uncommit dialog calls an item: its name, or its kind's placeholder while it has none. */
export function uncommitDisplayName(item: Pick<Item, 'name' | 'kind'>): string {
  return item.name || (item.kind === 'project' ? 'New project' : 'New To-Do');
}
