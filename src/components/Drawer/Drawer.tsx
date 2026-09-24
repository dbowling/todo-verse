import { useEffect } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { useKeyboard } from '../../hooks/useKeyboard';

// New in batch a (`MOBILE_SPEC.md` §3, "Shared building blocks" and §4, "Layout (compact)"). Compact
// only: the sidebar as an off-canvas panel from the left. Width `min(85vw, 320px)`, scrim, closes on
// scrim tap, on Escape, and on navigation (`setView`) — navigation-close is the caller's job (it already
// knows about `setView`/`view`; see `AppContainer.tsx`, which closes the drawer in an effect on `view`
// change). Safe-area padding on the top, bottom and left.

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

  if (!open) {
    return null;
  }

  function handleScrimClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  return createPortal(
    <div className="c-drawer" onClick={handleScrimClick}>
      <div className={clsx('c-drawer__panel', 'l-container__sidebar')}>{children}</div>
    </div>,
    document.body
  );
}

export default Drawer;
