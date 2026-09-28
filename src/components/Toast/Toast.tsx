import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { m } from 'motion/react';
import clsx from 'clsx';
import { slideUp } from '../../motion';

// No Ember original, new for the sidebar/tag drop targets (WP2). A single transient notification —
// `useToast()`'s `showToast`/`dismissToast` own *when* one shows; this component only renders it and
// owns the auto-dismiss timer. Portaled to `document.body` like `ModalDialog`/`Sheet`/`Drawer`, so it
// always sits above the current view regardless of where it's rendered from (`AppContainer`).
//
// `role="alert"` for a warning (assertive, interrupts the screen reader) vs `role="status"` for info
// (polite) — matches how `RollbackBanner` uses `role="status"` for its own non-urgent notice.

export interface ToastProps {
  message: string;
  tone?: 'warning' | 'info';
  /** Milliseconds before `onDismiss` fires automatically. */
  duration?: number;
  onDismiss: () => void;
}

export function Toast({ message, tone = 'warning', duration = 4000, onDismiss }: ToastProps) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, duration);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message, tone, duration]);

  return createPortal(
    <m.div
      className={clsx('c-toast', `c-toast--${tone}`)}
      role={tone === 'warning' ? 'alert' : 'status'}
      variants={slideUp}
      initial="initial"
      animate="animate"
      exit="exit"
    >
      <span className="c-toast__message">{message}</span>
      <button type="button" className="c-toast__dismiss" aria-label="Dismiss" onClick={onDismiss}>
        ×
      </button>
    </m.div>,
    document.body
  );
}

export default Toast;
