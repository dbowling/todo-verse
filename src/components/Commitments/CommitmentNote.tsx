import type { Item } from '../../models/types';
import { useCommitments } from './useCommitments';

// E1 (VIEWS_SPEC.md §2.2): a committed item whose deadline was cleared elsewhere (a concurrent edit; the
// server doesn't enforce it) is shown as `important`, and its detail says how to fix it.

export function CommitmentNote({ item }: { item: Pick<Item, 'importance' | 'deadline'> }) {
  const { isCommittedWithoutDeadline } = useCommitments();
  if (!isCommittedWithoutDeadline(item)) {
    return null;
  }
  return (
    <div className="c-commit-note" role="status" data-testid="commitment-note">
      Committed without a deadline: set one or uncommit
    </div>
  );
}

export default CommitmentNote;
