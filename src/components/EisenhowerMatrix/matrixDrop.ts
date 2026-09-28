// E3 (VIEWS_SPEC.md §2.4, EM12): what dropping cards into a matrix cell means, as a pure plan. The
// component (`EisenhowerMatrix.tsx`) turns a plan into the confirm / deadline prompts and the two writes
// (mock importance now, `setItemsDeadline` for real); keeping the rules here makes each row of the §2.4
// table unit-testable. Nothing is applied until the prompts are answered, and cancelling anywhere leaves
// everything untouched ("cancelling puts the card back").

import type { Item } from '../../models/types';
import { isUrgent } from '../../models/selectors';
import { CELL_META, isImportant, type Importance, type MatrixCellId } from './matrixModel';

export interface MatrixDropPlan {
  /** The importance each moved item ends up with — only items whose importance changes. */
  importance: Record<string, Importance>;
  /** Committed items this drop uncommits by moving them into a Not-important quadrant or the Unsorted
   * tray: ask first. */
  uncommitIds: string[];
  /** A deadline the drop needs the user to choose, for these items, before anything is applied:
   * `urgent` — into an Urgent quadrant while not urgent (today, the end of the window, or earlier);
   * `later` — out of Urgent into a Not-urgent quadrant (a date after today, or clear it — `canClear` is
   * false while any of the items stays committed, since a commitment needs a deadline). */
  deadline:
    null | { kind: 'urgent'; ids: string[] } | { kind: 'later'; ids: string[]; canClear: boolean };
}

export function isEmptyPlan(plan: MatrixDropPlan): boolean {
  return Object.keys(plan.importance).length === 0 && plan.deadline === null;
}

/** The plan for moving `items` into `to`, from their current importance and urgency. */
export function planMatrixDrop(
  items: Item[],
  to: MatrixCellId,
  importanceOf: (id: string) => Importance,
  now: Date
): MatrixDropPlan {
  const meta = CELL_META[to];
  const plan: MatrixDropPlan = { importance: {}, uncommitIds: [], deadline: null };
  const needUrgentDeadline: string[] = [];
  const needLaterDeadline: string[] = [];
  let clearRefused = false;

  for (const item of items) {
    const current = importanceOf(item.id);

    let next: Importance;
    if (meta.important === null) {
      // Into Unsorted: importance goes back to undecided, the deadline is untouched.
      next = null;
    } else if (meta.important) {
      // Into Important: unchanged if already important or committed.
      next = isImportant(current) ? current : 'important';
    } else {
      next = 'notImportant';
    }

    if (next !== current) {
      plan.importance[item.id] = next;
    }
    if (current === 'committed' && next !== 'committed') {
      plan.uncommitIds.push(item.id);
    }

    const urgent = isUrgent(item, now);
    if (meta.urgent === true && !urgent) {
      needUrgentDeadline.push(item.id);
    } else if (meta.urgent === false && urgent) {
      needLaterDeadline.push(item.id);
      if (next === 'committed') {
        clearRefused = true;
      }
    }
  }

  // A drop targets one column, so only one of the two can be non-empty.
  if (needUrgentDeadline.length > 0) {
    plan.deadline = { kind: 'urgent', ids: needUrgentDeadline };
  } else if (needLaterDeadline.length > 0) {
    plan.deadline = { kind: 'later', ids: needLaterDeadline, canClear: !clearRefused };
  }

  return plan;
}
