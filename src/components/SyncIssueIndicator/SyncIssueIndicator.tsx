import type { MouseEvent } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { useModal } from '../../state';
import { useRecordSyncIssues } from '../../sync/status';
import type { Collection } from '../../sync/types';
import { pop } from '../../motion';
import { Icon } from '../Icon';
import { SyncIssueDialog } from '../SyncIssueDialog';

// New for Toverse (SYNC_DESIGN.md §14.1, D16) — no Ember original to port. A caution icon shown in a
// task/project row (`ItemsTask`/`TaskInfo`, `ItemsProject`) and the project header (`ProjectForm`) when at
// least one quarantined outbox unit touches that record. Renders nothing outside a `SyncContext`
// (Storybook's default stories, local mode) or when nothing is quarantined for `collection`/`id` —
// `useRecordSyncIssues` already returns `[]` in both cases, so this component never needs to check
// `SyncContext` itself.

export interface SyncIssueIndicatorProps {
  collection: Collection;
  id: string;
}

export function SyncIssueIndicator({ collection, id }: SyncIssueIndicatorProps) {
  const issues = useRecordSyncIssues(collection, id);
  const { openModal } = useModal();
  const hasIssues = issues.length > 0;

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    // This button lives inside a row (`ItemsTask`/`ItemsProject`) whose own `onClick`/`onMouseDown`
    // select or open it — clicking the indicator must only open the dialog, never also select/edit the
    // row underneath it.
    event.stopPropagation();
    openModal({
      title: 'Sync problem',
      body: <SyncIssueDialog collection={collection} id={id} />
    });
  }

  return (
    <AnimatePresence>
      {hasIssues && (
        <m.button
          type="button"
          className="c-sync-issue-indicator"
          aria-label="Sync problem"
          title="Sync problem"
          variants={pop}
          initial="initial"
          animate="animate"
          exit="exit"
          onMouseDown={event => event.stopPropagation()}
          onDoubleClick={event => event.stopPropagation()}
          onClick={handleClick}
        >
          <Icon name="caution" className="c-icon c-icon--14 c-icon--caution" />
        </m.button>
      )}
    </AnimatePresence>
  );
}

export default SyncIssueIndicator;
