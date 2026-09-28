import type { MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { m } from 'motion/react';
import type { Variants } from 'motion/react';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useLayout } from '../../hooks/useLayout';
import { durations, easings, fade } from '../../motion';
import { Icon } from '../Icon';
import { Sheet } from '../Sheet';

// Ported from `../app/components/modal-dialog.js` + `../app/templates/components/modal-dialog.hbs`.
// `ember-elsewhere`'s `to-elsewhere name="modal"` is replaced by rendering this via `createPortal`
// into `document.body` (the store's `useModal()` + `AppContainer` do the actual "elsewhere" wiring;
// this component only needs to portal itself).
//
// Track M (M4): the hand-rolled `waitForAnimations`/`is-transitioning-*` exit is replaced by
// `AnimatePresence` (owned by `AppContainer`, since that's what conditionally mounts this
// component) + `motion`. `c-dialog` is an `m.div` with the shared `fade` preset; `c-dialog__inner`
// is an `m.div` with a locally-built variant matching the old `drop-fade-below` keyframes (`y: -20`
// isn't one of the shared presets, so it's assembled from `durations`/`easings` instead).

/** Matches the ported `drop-fade-below` CSS keyframes (`src/styles/base/animation.css`). */
const dropFadeBelow: Variants = {
  initial: { opacity: 0, y: -20 },
  animate: { opacity: 1, y: 0, transition: { duration: durations.base, ease: easings.easeOut } },
  exit: { opacity: 0, y: -20, transition: { duration: durations.base, ease: easings.easeIn } }
};

export interface ModalDialogProps {
  title: ReactNode;
  closeTitle?: string;
  /** `close=(action ...)` — invoked once the closing animation finishes. */
  close: () => void;
  children?: ReactNode;
}

export function ModalDialog({ title, closeTitle, close, children }: ModalDialogProps) {
  const { compact } = useLayout();

  function closeDialog() {
    close();
  }

  useKeyboard({ Escape: () => closeDialog() }, { enabled: !compact });

  function handleRootClick(event: MouseEvent<HTMLDivElement>) {
    if (event.currentTarget === event.target) {
      closeDialog();
    }
  }

  // MOBILE_SPEC.md §4 ("Dialogs"): rendered as a `Sheet` on compact instead of a centered dialog.
  if (compact) {
    return (
      <Sheet title={title} closeTitle={closeTitle ?? 'Close'} closeIcon close={close}>
        {children}
      </Sheet>
    );
  }

  return createPortal(
    <m.div
      className="c-dialog"
      variants={fade}
      initial="initial"
      animate="animate"
      exit="exit"
      onClick={handleRootClick}
    >
      <m.div
        className="c-dialog__inner js-dialog-body"
        variants={dropFadeBelow}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        <div className="c-dialog__header">
          <div className="c-dialog__buttons-wrap" />

          <div className="c-dialog__title">{title}</div>

          <div className="c-dialog__buttons-wrap">
            <button
              className="c-dialog__button"
              onClick={closeDialog}
              aria-label={closeTitle ?? 'Close'}
              title={closeTitle ?? 'Close'}
            >
              <Icon name="no" className="c-icon c-icon--no c-icon--18" />
            </button>
          </div>
        </div>

        <div className="c-dialog__body">{children}</div>

        <div className="c-dialog__footer" />
      </m.div>
    </m.div>,
    document.body
  );
}

export default ModalDialog;
