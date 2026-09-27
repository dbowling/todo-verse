import type { ReactNode } from 'react';
import type { FlagKey } from './registry';
import { useFlag } from './useFlag';

export interface FlagProps {
  /** The flag key to evaluate. Unknown keys don't typecheck. */
  name: FlagKey;
  /** Rendered while the flag is off. Defaults to `null` (renders nothing). */
  fallback?: ReactNode;
  /** Rendered while the flag is on. */
  children: ReactNode;
}

/** Renders `children` when `name` is on, `fallback` otherwise (FEATURE_FLAGS.md §3). Turning the flag
 * off never changes data - see FEATURE_FLAGS.md §4 (Guards) for the view/menu-item/shortcut guard points
 * built on this in F5. */
export function Flag({ name, fallback = null, children }: FlagProps) {
  const enabled = useFlag(name);
  return <>{enabled ? children : fallback}</>;
}
