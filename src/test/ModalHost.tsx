import type { ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { useModal } from '../state';
import { ModalDialog } from '../components/ModalDialog';

// A minimal stand-in for the slice of `AppContainer` that actually renders `useModal()`'s `modal` state
// through `ModalDialog` (see `AppContainer.tsx`'s own `{modal && <ModalDialog ...>}`). Stories for
// components that call `openModal` (`SyncIssueIndicator`, `SyncIssueDialog`, `SyncPanel`) need this so a
// play function can assert the dialog actually appears — rendering just the component under test, without
// something consuming `ModalContext`, would call `openModal` into a void no story could observe.
export function ModalHost({ children }: { children: ReactNode }) {
  const { modal, closeModal } = useModal();

  return (
    <>
      {children}
      <AnimatePresence>
        {modal && (
          <ModalDialog title={modal.title} close={modal.onClose ?? closeModal}>
            {modal.body}
          </ModalDialog>
        )}
      </AnimatePresence>
    </>
  );
}

export default ModalHost;
