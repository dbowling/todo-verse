// The app-wide feature-flags root (FEATURE_FLAGS.md §3/F3/F4). `FeatureFlagsProvider` itself is a plain,
// stateless evaluator (FF2) — something above it has to own the `dev` (F3, device-local) and `system`/`user`
// (F4, PocketBase) tiers as state and feed them in as props. `main.tsx` wraps `<Root>` (`PersistedApp` or
// `SyncedApp`) in a single top-level `<FlagsRoot>` rather than a bare `<FeatureFlagsProvider>`, so:
//
//  - the dev panel (F3, rendered deep inside `Root` by `DevMenu`) can set a device override and have every
//    `useFlag`/`useFlags` consumer in the tree re-render with it applied, and
//  - `SyncedApp` (F4, also deep inside `Root`) can push down the `feature_flags`/`user_feature_flags` merge
//    it fetches after sign-in, without either of them needing to sit *above* `Root` themselves.
//
// `FlagsControlContext` is what makes that possible: a way for a descendant to push data *up* into this
// component's state, the same shape `SyncContext`/`useSyncActions` already gives the sync engine.

import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { FeatureFlagsProvider } from './FeatureFlagsProvider';
import type { FlagValues } from './evaluate';
import type { FlagMeta, FlagMetaValues } from './meta';
import { resolveFlagMeta } from './meta';
import { registry, type FlagKey } from './registry';
import {
  devOverrideValue,
  loadDevOverrides,
  setDevOverride,
  type DevOverrideValue
} from './sources/devOverrides';

export interface PbFlagValues {
  system: FlagValues;
  user: FlagValues;
  /** F6: `feature_flags.userOptIn`/`title`/`details`, keyed by flag key (not id) — see
   * `sources/pocketbase.ts`'s `mergeFlagRecords`. */
  meta: FlagMetaValues;
}

/** F8: writes a signed-in user's own `user_feature_flags` override directly against PocketBase — not
 * through the sync outbox, since flags aren't sync data (FEATURE_FLAGS.md §6). `SyncedApp` supplies the
 * real implementation (`flags/useWaysOfWorking.ts`'s call site); `null` means there's no live writer at
 * all (local mode, Storybook, or before the engine's first connect). */
export interface OptInWriter {
  setOverride(key: FlagKey, enabled: boolean): Promise<void>;
  /** Deletes the override, if any — "back to the default" (FEATURE_FLAGS.md §6, "Use default"). */
  clearOverride(key: FlagKey): Promise<void>;
}

export interface FlagsControlContextValue {
  /** F3: every stored dev override, `key in devOverrides` iff there is one (see `devOverrides.ts`). */
  devOverrides: FlagValues;
  /** F3: the dev panel's per-flag control value (`'default' | 'on' | 'off'`), derived from `devOverrides`. */
  getDevOverride(key: FlagKey): DevOverrideValue;
  /** F3: sets or clears one flag's device-local override; persists it and updates every consumer. */
  setDevOverride(key: FlagKey, value: DevOverrideValue): void;
  /** F4: `SyncedApp`'s PocketBase flags source calls this with every fetch/cache-load/realtime update.
   * `null` (the initial state, and local mode's permanent state) means "no PocketBase source at all" —
   * `FlagsRoot` passes nothing for `system`/`user` in that case, falling through to the code default. */
  setPbFlags(values: PbFlagValues | null): void;
  /** F6: this key's resolved opt-in metadata (server `feature_flags` row wins over the registry's
   * fallback copy), or `undefined` when it isn't opt-in in either tier — see `meta.ts`. */
  getFlagMeta(key: FlagKey): FlagMeta | undefined;
  /** F8: the live opt-in writer, or `null` when there is none (local mode, Storybook, offline before
   * the engine ever connects). `SyncedApp` sets/clears this alongside `setPbFlags`. */
  optInWriter: OptInWriter | null;
  /** F8: `SyncedApp` registers/unregisters its PocketBase-backed writer here. */
  setOptInWriter(writer: OptInWriter | null): void;
}

export const FlagsControlContext = createContext<FlagsControlContextValue | null>(null);

/** F4's `setPbFlags`/F3's `setDevOverride`, for `SyncedApp`, the dev panel, and (via `useWaysOfWorking`)
 * the Settings screen's "Ways of working" section. Throws outside a `<FlagsRoot>` — every render tree
 * that uses flags at all provides one: `main.tsx` wraps the real app in `<FlagsRoot>`, and
 * `.storybook/preview.tsx`'s flags decorator provides a standalone `FlagsControlContextValue` of its own
 * instead (stories still use `FeatureFlagsProvider` directly for the actual flag evaluation — FF5's
 * toolbar already covers the dev tier there — but `useWaysOfWorking` needs *some* context value to read,
 * even a Storybook one with no live PocketBase source). */
export function useFlagsControl(): FlagsControlContextValue {
  const context = useContext(FlagsControlContext);
  if (!context) {
    throw new Error('useFlagsControl must be used within a <FlagsRoot>');
  }
  return context;
}

export interface FlagsRootProps {
  children: ReactNode;
}

export function FlagsRoot({ children }: FlagsRootProps) {
  const [devOverrides, setDevOverridesState] = useState<FlagValues>(() => loadDevOverrides());
  const [pbFlags, setPbFlagsState] = useState<PbFlagValues | null>(null);
  const [optInWriter, setOptInWriter] = useState<OptInWriter | null>(null);

  const handleSetDevOverride = useCallback((key: FlagKey, value: DevOverrideValue) => {
    setDevOverridesState(setDevOverride(key, value));
  }, []);

  const handleGetDevOverride = useCallback(
    (key: FlagKey) => devOverrideValue(devOverrides, key),
    [devOverrides]
  );

  const handleGetFlagMeta = useCallback(
    (key: FlagKey) => resolveFlagMeta(registry[key], pbFlags?.meta[key]),
    [pbFlags]
  );

  const controlValue = useMemo<FlagsControlContextValue>(
    () => ({
      devOverrides,
      getDevOverride: handleGetDevOverride,
      setDevOverride: handleSetDevOverride,
      setPbFlags: setPbFlagsState,
      getFlagMeta: handleGetFlagMeta,
      optInWriter,
      setOptInWriter
    }),
    [devOverrides, handleGetDevOverride, handleSetDevOverride, handleGetFlagMeta, optInWriter]
  );

  return (
    <FlagsControlContext.Provider value={controlValue}>
      <FeatureFlagsProvider dev={devOverrides} system={pbFlags?.system} user={pbFlags?.user}>
        {children}
      </FeatureFlagsProvider>
    </FlagsControlContext.Provider>
  );
}

export default FlagsRoot;
