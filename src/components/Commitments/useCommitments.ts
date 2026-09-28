import { useCallback, useMemo } from 'react';
import { useFlag } from '../../flags/useFlag';
import type { Item } from '../../models/types';
import { useThings } from '../../state';
import { isCommitment, isCommittedWithoutDeadline, sortCommittedFirst } from './commitmentsModel';

// E1/E5 (VIEWS_SPEC.md §2.5): everything a component needs to show or change a commitment, behind the
// `item.commitments` flag. With the flag off every predicate is `false`, `sort` is the identity and
// nothing renders (EM14: a stored `committed` reads as `important`). State is `item.importance` from the
// store; `commit`/`uncommit` are the store's actions, one reducer step (and so one record update per
// item) each, importance and deadline together.

type Committable = Pick<Item, 'importance' | 'deadline'>;

export interface Commitments {
  enabled: boolean;
  /** Badge / sort-first state: committed with a deadline. */
  isCommitted(item: Committable): boolean;
  /** Marked committed, deadline or not — decides whether the action reads "Commit" or "Uncommit". */
  isMarkedCommitted(item: Pick<Item, 'importance'>): boolean;
  /** §2.2: shows "Committed without a deadline: set one or uncommit". */
  isCommittedWithoutDeadline(item: Committable): boolean;
  /** Marks committed. Items with no deadline are refused by the store unless `deadline` is given, which
   * fills it in the same update. */
  commit(ids: string[], deadline?: Date): void;
  /** §2.5, EM15: `important`, and the deadline goes too when `removeDeadline` — one update per item. */
  uncommit(ids: string[], options: { removeDeadline: boolean }): void;
  /** EM5: committed items first, then the given order. Identity with the flag off. */
  sortCommittedFirst<T extends Committable>(items: T[]): T[];
}

export function useCommitments(): Commitments {
  const enabled = useFlag('item.commitments');
  const { actions } = useThings();

  const isCommitted = useCallback((item: Committable) => enabled && isCommitment(item), [enabled]);
  const isMarkedCommitted = useCallback(
    (item: Pick<Item, 'importance'>) => enabled && item.importance === 'committed',
    [enabled]
  );
  const withoutDeadline = useCallback(
    (item: Committable) => enabled && isCommittedWithoutDeadline(item),
    [enabled]
  );
  const sort = useCallback(
    <T extends Committable>(items: T[]) => (enabled ? sortCommittedFirst(items) : items),
    [enabled]
  );

  return useMemo(
    () => ({
      enabled,
      isCommitted,
      isMarkedCommitted,
      isCommittedWithoutDeadline: withoutDeadline,
      commit: (ids, deadline) => actions.commit(ids, deadline),
      uncommit: (ids, options) => actions.uncommit(ids, options),
      sortCommittedFirst: sort
    }),
    [enabled, isCommitted, isMarkedCommitted, withoutDeadline, sort, actions]
  );
}
