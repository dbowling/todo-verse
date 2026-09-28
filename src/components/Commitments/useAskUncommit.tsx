import { useCallback } from 'react';
import { useModal } from '../../state';
import { UncommitPrompt } from './UncommitPrompt';

// EM15: opens the one uncommit dialog in the shared modal. `apply(removeDeadline)` runs after the modal is
// closed and only on a choice; Cancel (or closing the dialog) never calls it. When none of the items has a
// deadline (a committed item can lose it to a concurrent edit, §2.2) there is nothing to ask about, so it
// uncommits at once.
export function useAskUncommit() {
  const { openModal, closeModal } = useModal();
  return useCallback(
    (
      names: string[],
      apply: (removeDeadline: boolean) => void,
      options: { canRemoveDeadline?: boolean; anyDeadline?: boolean } = {}
    ) => {
      if (options.anyDeadline === false) {
        apply(false);
        return;
      }
      openModal({
        title: 'Uncommit',
        body: (
          <UncommitPrompt
            names={names}
            canRemoveDeadline={options.canRemoveDeadline}
            onUncommit={removeDeadline => {
              // Close first: `apply` may open the next dialog in its place.
              closeModal();
              apply(removeDeadline);
            }}
            onCancel={closeModal}
          />
        )
      });
    },
    [openModal, closeModal]
  );
}
