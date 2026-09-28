// E2 (VIEWS_SPEC.md §2.1/§2.3): the pure half of the Eisenhower matrix mockup — urgency, importance and
// which cell an item belongs in. `importance` does not exist in the data model yet (E4 adds it), so
// everything here takes it as an argument (`importanceOf`), fed by `item.importance` (E5). `isUrgent` moved to `src/models/selectors.ts` (E4).

import type { Importance, Item } from '../../models/types';
import { compareOrder } from '../../models/order';
import { effectiveImportance, isUrgent } from '../../models/selectors';

// The type lives in the data model now (E4); re-exported so the matrix files keep importing it from here.
export type { Importance };
// EM14's helper lives with the selectors (E5); re-exported so the matrix files keep importing it from here.
export { effectiveImportance };

export type QuadrantId = 'do' | 'schedule' | 'delegate' | 'eliminate';
export type MatrixCellId = QuadrantId | 'unsorted';

export const QUADRANT_IDS: QuadrantId[] = ['do', 'schedule', 'delegate', 'eliminate'];
export const MATRIX_CELL_IDS: MatrixCellId[] = [...QUADRANT_IDS, 'unsorted'];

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
