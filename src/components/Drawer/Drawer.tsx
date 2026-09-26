import { useEffect } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import clsx from 'clsx';
import { useKeyboard } from '../../hooks/useKeyboard';
import { fade, slideFromLeft } from '../../motion';

// New in batch a (`MOBILE_SPEC.md` §3, "Shared building blocks" and §4, "Layout (compact)"). Compact
// only: the sidebar as an off-canvas panel from the left. Width `min(85vw, 320px)`, scrim, closes on
// scrim tap, on Escape, and on navigation (`setView`) — navigation-close is the caller's job (it already
// knows about `setView`/`view`; see `AppContainer.tsx`, which closes the drawer in an effect on `view`
// change). Safe-area padding on the top, bottom and left.
//
// Track M (M3): `Drawer` owns `open`, so it owns the `AnimatePresence` — the scrim fades and the panel
// slides in/out from the left (replacing the ported `ember-animated` slide + the CSS `animation:` this
// used to have). The portal itself always renders; `AnimatePresence` handles mounting/unmounting the
// scrim + panel so the exit animation gets a chance to play.

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  children?: ReactNode;
}

export function Drawer({ open, onClose, children }: DrawerProps) {
  useKeyboard({ Escape: () => onClose() }, { enabled: open });

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function handleScrimClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          className="c-drawer"
          onClick={handleScrimClick}
          variants={fade}
          initial="initial"
          animate="animate"
          exit="exit"
        >
          <m.div
            className={clsx('c-drawer__panel', 'l-container__sidebar')}
            variants={slideFromLeft}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            {children}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export default Drawer;
