// E2 (VIEWS_SPEC.md §2.1/§2.3): the pure half of the Eisenhower matrix mockup — urgency, importance and
// which cell an item belongs in. `importance` does not exist in the data model yet (E4 adds it), so
// everything here takes it as an argument (`importanceOf`), fed by `MockImportanceProvider` (EM13). When
// E4 lands, `isUrgent` moves to `src/models/selectors.ts` (with the urgency window) and `importanceOf`
// becomes `item.importance`.

import { endOfDay } from 'date-fns';
import type { Item } from '../../models/types';
import { compareOrder } from '../../models/order';

/** EM3: `null` means "undecided" on purpose — it is what puts an item in the Unsorted tray, so it must
 * never be collapsed into `notImportant`. */
export type Importance = null | 'notImportant' | 'important' | 'committed';

export type QuadrantId = 'do' | 'schedule' | 'delegate' | 'eliminate';
export type MatrixCellId = QuadrantId | 'unsorted';

export const QUADRANT_IDS: QuadrantId[] = ['do', 'schedule', 'delegate', 'eliminate'];
export const MATRIX_CELL_IDS: MatrixCellId[] = [...QUADRANT_IDS, 'unsorted'];

/** EM1: urgent when the deadline is on or before the end of the urgency window — always "the end of
 * today" until Epic P's P4 makes it a preference (EM2). Overdue items are urgent. */
export function isUrgent(item: Pick<Item, 'deadline'>, now: Date): boolean {
  return item.deadline !== null && item.deadline.getTime() <= endOfDay(now).getTime();
}

/** EM14: what the app treats an item's importance as. With `item.commitments` off there are no
 * commitments anywhere, so a stored `committed` reads as `important` (same quadrant, no badge, no
 * committed-first sorting, nothing asks about uncommitting). Nothing is rewritten: turning the flag back
 * on brings the commitment back. `null` stays `null` (EM3). */
export function effectiveImportance(importance: Importance, commitmentsOn: boolean): Importance {
  return importance === 'committed' && !commitmentsOn ? 'important' : importance;
}

/** EM4: committed counts as important in the matrix. */
export function isImportant(importance: Importance): boolean {
  return importance === 'important' || importance === 'committed';
}

export function cellFor(importance: Importance, urgent: boolean): MatrixCellId {
  if (importance === null) {
    return 'unsorted';
  }
  if (isImportant(importance)) {
    return urgent ? 'do' : 'schedule';
  }
  return urgent ? 'delegate' : 'eliminate';
}

export type MatrixCells = Record<MatrixCellId, Item[]>;

/** Sorts `items` into the four quadrants and the Unsorted tray. Inside a cell: committed items first,
 * then the existing `order` key (VIEWS_SPEC.md §2.3). */
export function groupIntoCells(
  items: Item[],
  importanceOf: (id: string) => Importance,
  now: Date
): MatrixCells {
  const cells: MatrixCells = { do: [], schedule: [], delegate: [], eliminate: [], unsorted: [] };

  for (const item of items) {
    cells[cellFor(importanceOf(item.id), isUrgent(item, now))].push(item);
  }

  for (const id of MATRIX_CELL_IDS) {
    cells[id].sort((a, b) => {
      const aCommitted = importanceOf(a.id) === 'committed';
      const bCommitted = importanceOf(b.id) === 'committed';
      if (aCommitted !== bCommitted) {
        return aCommitted ? -1 : 1;
      }
      return compareOrder(a, b);
    });
  }

  return cells;
}

export const CELL_META: Record<
  MatrixCellId,
  { label: string; hint: string; important: boolean | null; urgent: boolean | null }
> = {
  do: { label: 'Do', hint: 'Important · Urgent', important: true, urgent: true },
  schedule: { label: 'Schedule', hint: 'Important · Not urgent', important: true, urgent: false },
  delegate: { label: 'Delegate', hint: 'Not important · Urgent', important: false, urgent: true },
  eliminate: {
    label: 'Eliminate',
    hint: 'Not important · Not urgent',
    important: false,
    urgent: false
  },
  unsorted: { label: 'Unsorted', hint: 'Not yet decided', important: null, urgent: null }
};
