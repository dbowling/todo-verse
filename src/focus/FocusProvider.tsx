import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { resolveFocus, type Focus } from '../models/focus';
import { useFlag } from '../flags/useFlag';
import { useThings } from '../state';

// AF2 (AREAS_AND_OKRS.md §3.3): Focus is client-only state, never in `ThingsData` or the outbox (AO8). This
// holds the raw choice in React state; `useFocus().focus` is the *effective* focus: `'all'` while the
// `area.focus` flag is off, and `'all'` when the chosen tag was deleted or demoted (AE2 fallback).
//
// Seams for AF3: `initialFocus` (per-device persistence loads into it) and `onFocusChange` (persistence
// writes from it); the control and the ⌥0–⌥9 shortcuts call `setFocus`. Stories pin a focus with
// `initialFocus`.

export interface FocusContextValue {
  /** The effective focus every list scopes by. */
  focus: Focus;
  setFocus(focus: Focus): void;
}

const FocusContext = createContext<FocusContextValue | null>(null);

const NO_PROVIDER: FocusContextValue = { focus: 'all', setFocus: () => {} };

export interface FocusProviderProps {
  initialFocus?: Focus;
  onFocusChange?(focus: Focus): void;
  children: ReactNode;
}

export function FocusProvider({
  initialFocus = 'all',
  onFocusChange,
  children
}: FocusProviderProps) {
  const { data } = useThings();
  const flagOn = useFlag('area.focus');
  const [chosen, setChosen] = useState<Focus>(initialFocus);

  const setFocus = useCallback(
    (next: Focus) => {
      setChosen(next);
      onFocusChange?.(next);
    },
    [onFocusChange]
  );

  const focus = flagOn ? resolveFocus(chosen, data) : 'all';
  const value = useMemo(() => ({ focus, setFocus }), [focus, setFocus]);

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

/** The effective focus and its setter. Without a `FocusProvider` (a story rendering one view or the sidebar
 * on its own) focus is `'all'` and `setFocus` does nothing, so existing stories need no change. */
export function useFocus(): FocusContextValue {
  return useContext(FocusContext) ?? NO_PROVIDER;
}
