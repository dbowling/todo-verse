import { useCallback, useMemo } from 'react';
import { useFlag } from '../../flags/useFlag';
import { effectiveImportance } from '../../models/selectors';
import type { Importance, Item } from '../../models/types';
import { useThings } from '../../state';

// E5: the matrix's view of importance, read from the items it is given (`item.importance`, store data) and written through the
// store's `setImportance` (E6 replaces the writes with one action per drop). EM14: `importanceOf` runs
// through `effectiveImportance`, so with `item.commitments` off a stored `committed` is `important` —
// which makes grouping, sorting and `planMatrixDrop` (no uncommit question) follow with no flag checks of
// their own.
export interface MatrixImportance {
  importanceOf(id: string): Importance;
  /** Applies the new importance per item; ids that share a value go in one store action. */
  setImportance(changes: Record<string, Importance>): void;
  commitmentsOn: boolean;
}

export function useMatrixImportance(items: Item[]): MatrixImportance {
  const commitmentsOn = useFlag('item.commitments');
  const { actions } = useThings();
  const stored = useMemo(
    () => new Map<string, Importance>(items.map(item => [item.id, item.importance])),
    [items]
  );
  const importanceOf = useCallback(
    (id: string) => effectiveImportance(stored.get(id) ?? null, commitmentsOn),
    [stored, commitmentsOn]
  );
  const setImportance = useCallback(
    (changes: Record<string, Importance>) => {
      const groups = new Map<Importance, string[]>();
      for (const [id, importance] of Object.entries(changes)) {
        groups.set(importance, [...(groups.get(importance) ?? []), id]);
      }
      for (const [importance, ids] of groups) {
        actions.setImportance(ids, importance);
      }
    },
    [actions]
  );
  return { importanceOf, setImportance, commitmentsOn };
}
