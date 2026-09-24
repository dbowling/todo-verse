import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useLayout } from '../../hooks/useLayout';
import { Sheet } from '../Sheet';

// Ported from `../app/components/modal-dialog.js` + `../app/templates/components/modal-dialog.hbs`.
// `ember-elsewhere`'s `to-elsewhere name="modal"` is replaced by rendering this via `createPortal`
// into `document.body` (the store's `useModal()` + `AppContainer` do the actual "elsewhere" wiring;
// this component only needs to portal itself).

function waitForAnimations(el: HTMLElement | null): Promise<void> {
  return new Promise(resolve => {
    if (!el) {
      resolve();
      return;
    }

    window.requestAnimationFrame(() => {
      const { animationName, animationPlayState } = window.getComputedStyle(el);

      if (animationName === 'none' && animationPlayState !== 'running') {
        resolve();
        return;
      }

      el.addEventListener('animationend', () => resolve(), { once: true });
    });
  });
}

export interface ModalDialogProps {
  title: ReactNode;
  closeTitle?: string;
  /** `close=(action ...)` — invoked once the closing animation finishes. */
  close: () => void;
  children?: ReactNode;
}

export function ModalDialog({ title, closeTitle, close, children }: ModalDialogProps) {
  const { compact } = useLayout();
  const rootRef = useRef<HTMLDivElement>(null);
  const [isTransitioningIn, setIsTransitioningIn] = useState(true);
  const [isTransitioningOut, setIsTransitioningOut] = useState(false);

  useEffect(() => {
    let cancelled = false;

    waitForAnimations(rootRef.current).then(() => {
      if (!cancelled) {
        setIsTransitioningIn(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  function closeDialog() {
    setIsTransitioningOut(true);

    waitForAnimations(rootRef.current).then(() => {
      setIsTransitioningOut(false);
      close();
    });
  }

  useKeyboard({ Escape: () => closeDialog() }, { enabled: !compact });

  function handleRootClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === rootRef.current) {
      closeDialog();
    }
  }

  // MOBILE_SPEC.md §4 ("Dialogs"): rendered as a `Sheet` on compact instead of a centered dialog.
  if (compact) {
    return (
      <Sheet title={title} closeTitle={closeTitle ?? 'Cancel'} close={close}>
        {children}
      </Sheet>
    );
  }

  return createPortal(
    <div
      ref={rootRef}
      className={clsx(
        'c-dialog',
        isTransitioningIn && 'is-transitioning-in',
        isTransitioningOut && 'is-transitioning-out'
      )}
      onClick={handleRootClick}
    >
      <div className="c-dialog__inner js-dialog-body">
        <div className="c-dialog__header">
          <div className="c-dialog__buttons-wrap" />

          <div className="c-dialog__title">{title}</div>

          <div className="c-dialog__buttons-wrap">
            <button className="c-dialog__button" onClick={closeDialog}>
              {closeTitle ?? 'Cancel'}
            </button>
          </div>
        </div>

        <div className="c-dialog__body">{children}</div>

        <div className="c-dialog__footer" />
      </div>
    </div>,
    document.body
  );
}

export default ModalDialog;
