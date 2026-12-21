import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { resolveFocus, type Focus } from '../models/focus';
import { useFlag } from '../flags/useFlag';
import { useThings } from '../state';
import { loadStoredFocus, saveStoredFocus, useDeviceState } from './deviceState';

// AF2 (AREAS_AND_OKRS.md §3.3): Focus is client-only state, never in `ThingsData` or the outbox (AO8). This
// holds the raw choice in React state; `useFocus().focus` is the *effective* focus: `'all'` while the
// `area.focus` flag is off, and `'all'` when the chosen tag was deleted or demoted (AE2 fallback).
//
// AF3: with a device state injected (`DeviceStateProvider`, by the app shells) the choice is loaded from
// `toverse.focus.v1.<userId>` on mount and written back on every change, so a reload restores Focus on this
// device only. When the chosen tag is deleted or demoted the fallback to All is written back too (AE2).
// `initialFocus` pins the starting focus (stories) and `onFocusChange` observes changes; the control and
// the ⌥0–⌥9 shortcuts call `setFocus`.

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
  const device = useDeviceState();
  const [chosen, setChosen] = useState<Focus>(initialFocus);
  const deviceState = device?.state;
  const deviceUserId = device?.userId;
  // Set once the person picks something, so a slow load of the stored value never overrides it.
  const touchedRef = useRef(false);

  const persist = useCallback(
    (next: Focus) => {
      if (deviceState && deviceUserId !== undefined) {
        void saveStoredFocus({ state: deviceState, userId: deviceUserId }, next);
      }
    },
    [deviceState, deviceUserId]
  );

  useEffect(() => {
    if (!deviceState || deviceUserId === undefined) {
      return;
    }
    let cancelled = false;
    void loadStoredFocus({ state: deviceState, userId: deviceUserId }).then(stored => {
      if (!cancelled && !touchedRef.current && stored !== undefined) {
        setChosen(stored);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [deviceState, deviceUserId]);

  const setFocus = useCallback(
    (next: Focus) => {
      touchedRef.current = true;
      setChosen(next);
      persist(next);
      onFocusChange?.(next);
    },
    [persist, onFocusChange]
  );

  // AE2: a focused tag that was deleted or demoted becomes All, and 'all' is written back. Only while the
  // flag is on (it may still be loading otherwise) and once the tag is gone from the loaded data.
  const resolved = resolveFocus(chosen, data);
  useEffect(() => {
    if (flagOn && resolved !== chosen) {
      setChosen(resolved);
      persist(resolved);
    }
  }, [flagOn, resolved, chosen, persist]);

  const focus = flagOn ? resolved : 'all';
  const value = useMemo(() => ({ focus, setFocus }), [focus, setFocus]);

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

/** The effective focus and its setter. Without a `FocusProvider` (a story rendering one view or the sidebar
 * on its own) focus is `'all'` and `setFocus` does nothing, so existing stories need no change. */
export function useFocus(): FocusContextValue {
  return useContext(FocusContext) ?? NO_PROVIDER;
}
