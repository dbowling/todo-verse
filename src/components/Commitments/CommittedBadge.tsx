import clsx from 'clsx';
import type { Item } from '../../models/types';
import { isProcessed } from '../../models/selectors';
import { formatDate } from '../../utils/formatDate';
import { useCommitments } from './useCommitments';

// E1 (VIEWS_SPEC.md §2.5, EM5): the one committed marker, used next to an item's name on list rows, board
// and matrix cards and the project header. Renders nothing unless the item is a commitment (committed and
// with a deadline, §2.2), still open, and `item.commitments` is on. `force` skips only the flag: the
// matrix (behind its own flag) has always marked committed cards.

/** The check-in-circle glyph, in the current text colour. Also used by the commit controls. */
export function CommittedMark({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="8" fill="currentColor" />
      <path
        d="M4.6 8.3l2.2 2.2 4.6-4.8"
        fill="none"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface CommittedBadgeProps {
  item: Pick<Item, 'id' | 'deadline' | 'status'>;
  force?: boolean;
  className?: string;
}

export function CommittedBadge({ item, force = false, className }: CommittedBadgeProps) {
  const { isCommitted } = useCommitments({ ignoreFlag: force });
  if (!item.deadline || !isCommitted(item) || isProcessed(item as Item)) {
    return null;
  }

  const label = `Committed, due ${formatDate(item.deadline)}`;

  return (
    <span
      className={clsx('c-committed-badge', className)}
      role="img"
      aria-label={label}
      title={label}
      data-testid="committed-badge"
    >
      <CommittedMark />
    </span>
  );
}

export default CommittedBadge;
