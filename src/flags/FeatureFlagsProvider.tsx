import type { ReactNode } from 'react';
import { createContext, useMemo } from 'react';
import type { EvaluateInputs, FlagResult } from './evaluate';
import { evaluateFlags } from './evaluate';
import { registry, type FlagKey } from './registry';

export interface FeatureFlagsContextValue {
  flags: Record<FlagKey, FlagResult>;
}

export const FeatureFlagsContext = createContext<FeatureFlagsContextValue | null>(null);

export interface FeatureFlagsProviderProps extends EvaluateInputs {
  children: ReactNode;
}

/** A plain React Context wrapper (FEATURE_FLAGS.md FF2, no library): evaluates every registered flag
 * (FF3's dev -> user -> system -> code precedence, via `evaluateFlags`) from whichever tiers the caller
 * passes in, and makes the result available to `useFlag`/`useFlags`/`<Flag>`.
 *
 * Transport-agnostic, like `ThingsProvider`'s `sync`: nothing here talks to a network. Wrapped around the
 * whole app in `src/main.tsx` with no props (code defaults only, F2); a future PocketBase source (F4)
 * fetches `system`/`user` and passes them down, and the dev panel (F3) supplies `dev`. Omitting a prop
 * entirely is different from passing `{}` only in that `{}` still participates in `evaluateFlags`'
 * `key in inputs.X` check the same way (no entries either way) - both fall through to the next tier. */
export function FeatureFlagsProvider({ dev, user, system, children }: FeatureFlagsProviderProps) {
  const flags = useMemo(() => evaluateFlags(registry, { dev, user, system }), [dev, user, system]);
  const value = useMemo<FeatureFlagsContextValue>(() => ({ flags }), [flags]);

  return <FeatureFlagsContext.Provider value={value}>{children}</FeatureFlagsContext.Provider>;
}
