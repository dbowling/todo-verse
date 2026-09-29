// E2/E6 (VIEWS_SPEC.md §2.1/§2.3): the matrix's static cell metadata. The selectors that sort items into
// cells (`matrixCells`, `cellFor`, `isImportant`, `effectiveImportance`, urgency) live in
// `src/models/selectors.ts` (E6) and read `item.importance`; they are re-exported here so the matrix files
// keep importing them from this module.

import type { Importance } from '../../models/types';
import type { MatrixCellId } from '../../models/selectors';

export type { Importance };
export {
  MATRIX_CELL_IDS,
  QUADRANT_IDS,
  cellFor,
  createMatrixCellsSelector,
  effectiveImportance,
  isImportant,
  matrixCells,
  type MatrixCellId,
  type MatrixCells,
  type QuadrantId
} from '../../models/selectors';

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
