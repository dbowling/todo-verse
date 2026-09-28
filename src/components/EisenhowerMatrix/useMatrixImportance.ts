import { useCallback } from 'react';
import { useFlag } from '../../flags/useFlag';
import { useMockImportance, type MockImportanceContextValue } from './MockImportanceProvider';
import { effectiveImportance } from './matrixModel';

// EM14: the matrix's view of importance. Same as `useMockImportance`, except `importanceOf` runs through
// `effectiveImportance`, so with `item.commitments` off a stored `committed` is `important` — which makes
// grouping, sorting and `planMatrixDrop` (no uncommit question) follow with no flag checks of their own.
// Writes are unchanged.
export function useMatrixImportance(): MockImportanceContextValue & { commitmentsOn: boolean } {
  const commitmentsOn = useFlag('item.commitments');
  const { importanceOf: raw, setImportance } = useMockImportance();
  const importanceOf = useCallback(
    (id: string) => effectiveImportance(raw(id), commitmentsOn),
    [raw, commitmentsOn]
  );
  return { importanceOf, setImportance, commitmentsOn };
}
