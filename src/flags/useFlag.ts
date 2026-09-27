import { useContext } from 'react';
import type { FlagResult } from './evaluate';
import { FeatureFlagsContext } from './FeatureFlagsProvider';
import type { FlagKey } from './registry';

/** Every registered flag's evaluated `{ value, source }` (FF3). Used by the dev panel (F3), which needs
 * the source alongside the value; most call sites want `useFlag` instead. */
export function useFlags(): Record<FlagKey, FlagResult> {
  const context = useContext(FeatureFlagsContext);
  if (!context) {
    throw new Error('useFlags/useFlag must be used within a <FeatureFlagsProvider>');
  }
  return context.flags;
}

/** One flag's evaluated boolean value. Unknown keys don't typecheck (`FlagKey = keyof typeof registry`). */
export function useFlag(key: FlagKey): boolean {
  return useFlags()[key].value;
}
