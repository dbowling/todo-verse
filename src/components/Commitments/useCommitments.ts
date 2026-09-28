import { useCallback } from 'react';
import type { Item } from '../../models/types';
import { useFlag } from '../../flags/useFlag';
import { useMockImportance } from '../EisenhowerMatrix/MockImportanceProvider';
import { isCommitment, isCommittedWithoutDeadline, sortCommittedFirst } from './commitmentsModel';

// E1 (VIEWS_SPEC.md §2.5): everything a component needs to show or change a commitment, behind the
// `item.commitments` flag. With the flag off every predicate is `false`, `sort` is the identity and
// nothing renders. Commitment state comes from the mock importance context (EM13) until E4; writing it
// is a local change only (not saved, not synced).

type Deadlined = Pick<Item, 'id' | 'deadline'>;

export interface Commitments {
  enabled: boolean;
  /** Badge / sort-first state: committed with a deadline. */
  isCommitted(item: Deadlined): boolean;
  /** Marked committed, deadline or not — decides whether the action reads "Commit" or "Uncommit". */
  isMarkedCommitted(id: string): boolean;
  /** §2.2: shows "Committed without a deadline: set one or uncommit". */
  isCommittedWithoutDeadline(item: Deadlined): boolean;
  /** Marks committed. The caller has made sure each item has a deadline (or is about to give it one). */
  commit(ids: string[]): void;
  /** §2.5: sets `important` — still important, no longer a promise. */
  uncommit(ids: string[]): void;
  /** EM5: committed items first, then the given order. Identity with the flag off. */
  sortCommittedFirst<T extends Deadlined>(items: T[]): T[];
}

export function useCommitments(options: { ignoreFlag?: boolean } = {}): Commitments {
  const flag = useFlag('item.commitments');
  const enabled = flag || options.ignoreFlag === true;
  const { importanceOf, setImportance } = useMockImportance();

  const isCommitted = useCallback(
    (item: Deadlined) => enabled && isCommitment(item, importanceOf),
    [enabled, importanceOf]
  );
  const isMarkedCommitted = useCallback(
    (id: string) => enabled && importanceOf(id) === 'committed',
    [enabled, importanceOf]
  );
  const withoutDeadline = useCallback(
    (item: Deadlined) => enabled && isCommittedWithoutDeadline(item, importanceOf),
    [enabled, importanceOf]
  );
  const sort = useCallback(
    <T extends Deadlined>(items: T[]) =>
      enabled ? sortCommittedFirst(items, importanceOf) : items,
    [enabled, importanceOf]
  );

  const commit = useCallback(
    (ids: string[]) => setImportance(Object.fromEntries(ids.map(id => [id, 'committed' as const]))),
    [setImportance]
  );
  const uncommit = useCallback(
    (ids: string[]) => setImportance(Object.fromEntries(ids.map(id => [id, 'important' as const]))),
    [setImportance]
  );

  return {
    enabled,
    isCommitted,
    isMarkedCommitted,
    isCommittedWithoutDeadline: withoutDeadline,
    commit,
    uncommit,
    sortCommittedFirst: sort
  };
}
