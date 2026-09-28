import type { ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { useToast } from '../state';
import { Toast } from '../components/Toast';

// A minimal stand-in for the slice of `AppContainer` that renders `useToast()`'s `toast` state through
// `Toast` (mirrors `ModalHost`). Stories for components/handlers that call `showToast` (drop rejections,
// etc.) need this so a play function can assert the toast actually appears.
export function ToastHost({ children }: { children: ReactNode }) {
  const { toast, dismissToast } = useToast();

  return (
    <>
      {children}
      <AnimatePresence>
        {toast && (
          <Toast
            key={toast.id}
            message={toast.message}
            tone={toast.tone}
            onDismiss={() => dismissToast(toast.id)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

export default ToastHost;
