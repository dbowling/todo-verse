import { useMemo } from 'react';
import { useModal } from '../../state';
import { useSyncActions, useSyncSnapshot } from '../status';
import { downloadJson } from './download';
import { EraseWarningDialog } from './EraseWarningDialog';

export interface AccountActions {
  /** B6 / D8 "Log out": closes any open dialog (Settings), then drops the token. The local copy and the
   * outbox are kept for the next sign-in. */
  logout(): void;
  /** B6.3 / SYNC_DESIGN.md §13/D8 "Log out and erase": warns first, with an Export escape hatch, when
   * there is anything unsent or failed that erasing would lose for good; otherwise closes any open dialog
   * and erases straight away. */
  logoutAndErase(): void;
}

/** The one implementation of the account actions (Settings → Account, PREFERENCES.md P5). */
export function useAccountActions(): AccountActions {
  const { openModal, closeModal } = useModal();
  const syncActions = useSyncActions();
  const syncSnapshot = useSyncSnapshot();

  return useMemo(
    () => ({
      logout() {
        closeModal();
        void syncActions.logout();
      },
      logoutAndErase() {
        const outbox = syncSnapshot?.outbox ?? [];
        const quarantine = syncSnapshot?.quarantine ?? [];
        if (outbox.length === 0 && quarantine.length === 0) {
          closeModal();
          void syncActions.logoutAndErase();
          return;
        }
        // Replaces the Settings dialog (the modal is a single slot); Cancel closes it.
        openModal({
          title: 'Log out and erase',
          body: (
            <EraseWarningDialog
              outboxCount={outbox.length}
              quarantineCount={quarantine.length}
              onExport={() =>
                downloadJson(`toverse-unsent-${new Date().toISOString().slice(0, 10)}.json`, {
                  outbox,
                  quarantine
                })
              }
              onCancel={closeModal}
              onErase={() => {
                closeModal();
                void syncActions.logoutAndErase();
              }}
            />
          )
        });
      }
    }),
    [openModal, closeModal, syncActions, syncSnapshot]
  );
}
