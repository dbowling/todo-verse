import { useCallback, useEffect, useRef } from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { m } from 'motion/react';
import type { Variants } from 'motion/react';
import clsx from 'clsx';
import { useKeyboard } from '../../hooks/useKeyboard';
import { durations, easings, fade } from '../../motion';
import { Icon } from '../Icon';

// New in batch a (`MOBILE_SPEC.md` §3, "Shared building blocks"). A bottom sheet: portal, scrim, an
// optional title row with a Done/Cancel text button (or, opt-in via `closeIcon`, an icon (X) close
// button), pinned to the bottom, `max-height: 85dvh`, rounded top corners, `padding-bottom:
// env(safe-area-inset-bottom)`. Closes on scrim tap or Escape, traps focus. No drag-to-dismiss in v1.
// Mirrors `ModalDialog`'s props (`title`/`closeTitle`/`close`/`children`) so `ModalDialog` can render
// one of these on compact (see `ModalDialog.tsx`, which passes `closeIcon` so its confirmation dialogs
// don't show two "Cancel" buttons), and so `ResponsivePopover` can render one for its compact
// presentation (keeping the text button).
//
// Track M (M3): the scrim and inner panel are `m.div`s with `exit` variants; this component doesn't
// own `open`/`AnimatePresence` itself — whichever caller conditionally mounts a `Sheet` (`ModalDialog`,
// `ResponsivePopover`, `ProjectForm`'s "More" menu) wraps that condition in `AnimatePresence`, and this
// component just needs to render animatable elements so that exit works. Ported `ember-animated`
// slide-up/fade transitions are replaced by these variants instead of the CSS `animation:` this used to
// have.
const sheetSlide: Variants = {
  initial: { y: '100%' },
  animate: { y: 0, transition: { duration: durations.base, ease: easings.easeOut } },
  exit: { y: '100%', transition: { duration: durations.base, ease: easings.easeIn } }
};

export interface SheetProps {
  title?: ReactNode;
  closeTitle?: string;
  /** When true, the title row's close button is an icon (X) button instead of `closeTitle`/"Done"
   * text — used by `ModalDialog` so its confirmation dialogs don't show two "Cancel" buttons.
   * `ResponsivePopover`'s sheets leave this unset and keep their text "Done" button. */
  closeIcon?: boolean;
  /** Invoked when the scrim is tapped, Escape is pressed, or the title row's button is activated. */
  close: () => void;
  children?: ReactNode;
  className?: string;
  /** Receives the dialog element (`.c-sheet__inner`). `ResponsivePopover` passes its anchor's
   * `refs.setFloating` here so floating-ui's `useDismiss` treats taps inside the sheet as inside. */
  innerRef?: (node: HTMLDivElement | null) => void;
}

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  );
}

export function Sheet({
  title,
  closeTitle,
  closeIcon,
  close,
  children,
  className,
  innerRef
}: SheetProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const setBodyRef = useCallback(
    (node: HTMLDivElement | null) => {
      bodyRef.current = node;
      innerRef?.(node);
    },
    [innerRef]
  );

  useKeyboard({ Escape: () => close() });

  useEffect(() => {
    const container = bodyRef.current;
    if (!container) {
      return;
    }

    const focusable = getFocusable(container);
    (focusable[0] ?? container).focus();
  }, []);

  function handleRootClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === rootRef.current) {
      close();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab' || !bodyRef.current) {
      return;
    }

    const focusable = getFocusable(bodyRef.current);
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <m.div
      ref={rootRef}
      // `js-items-actions`: the outside-click handlers in TaskForm/AppMain ignore taps inside a sheet
      // (MOBILE_SPEC.md §5.3), the same way they ignore the desktop dropdowns.
      className={clsx('c-sheet', 'js-items-actions', className)}
      onClick={handleRootClick}
      onKeyDown={handleKeyDown}
      variants={fade}
      initial="initial"
      animate="animate"
      exit="exit"
    >
      <m.div
        ref={setBodyRef}
        className="c-sheet__inner"
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        variants={sheetSlide}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        {title !== undefined && (
          <div className="c-sheet__header">
            <div className="c-sheet__title">{title}</div>

            {closeIcon ? (
              <button
                className="c-sheet__close c-sheet__close--icon"
                onClick={close}
                aria-label={closeTitle ?? 'Close'}
                title={closeTitle ?? 'Close'}
              >
                <Icon name="no" className="c-icon c-icon--no c-icon--18" />
              </button>
            ) : (
              <button className="c-sheet__close" onClick={close}>
                {closeTitle ?? 'Done'}
              </button>
            )}
          </div>
        )}

        <div className="c-sheet__body">{children}</div>
      </m.div>
    </m.div>,
    document.body
  );
}

export default Sheet;
