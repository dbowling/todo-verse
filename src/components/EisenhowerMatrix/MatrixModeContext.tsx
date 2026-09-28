import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useFlag } from '../../flags/useFlag';
import type { MatrixListView } from './matrixItems';

// E2 (VIEWS_SPEC.md §2.6, EM10): the per-list List / Matrix choice. Default List, even with the flag on;
// held in React state at the app level (not persisted, resets on reload), one entry per list so switching
// lists keeps each list's own choice.

export type ListMode = 'list' | 'matrix';

export interface MatrixModeContextValue {
  modes: Partial<Record<MatrixListView, ListMode>>;
  setMode(view: MatrixListView, mode: ListMode): void;
}

const MatrixModeContext = createContext<MatrixModeContextValue>({ modes: {}, setMode: () => {} });

export function MatrixModeProvider({ children }: { children: ReactNode }) {
  const [modes, setModes] = useState<Partial<Record<MatrixListView, ListMode>>>({});

  const setMode = useCallback((view: MatrixListView, mode: ListMode) => {
    setModes(previous => ({ ...previous, [view]: mode }));
  }, []);

  const value = useMemo(() => ({ modes, setMode }), [modes, setMode]);

  return <MatrixModeContext.Provider value={value}>{children}</MatrixModeContext.Provider>;
}

/** The raw choice for `view` (`'list'` until switched), regardless of the flag. */
export function useListMode(view: MatrixListView): {
  mode: ListMode;
  setMode(mode: ListMode): void;
} {
  const { modes, setMode } = useContext(MatrixModeContext);
  const setForView = useCallback((mode: ListMode) => setMode(view, mode), [setMode, view]);
  return { mode: modes[view] ?? 'list', setMode: setForView };
}

/** Whether `view` should render the matrix right now: the flag is on *and* the list is switched to it. */
export function useIsMatrixShown(view: MatrixListView): boolean {
  const flagOn = useFlag('view.eisenhower');
  const { mode } = useListMode(view);
  return flagOn && mode === 'matrix';
}

/** `toggle(view)` flips one list between List and Matrix — the ⌘⌥M handler. */
export function useToggleListMode(): (view: MatrixListView) => void {
  const { modes, setMode } = useContext(MatrixModeContext);
  return useCallback(
    (view: MatrixListView) => setMode(view, (modes[view] ?? 'list') === 'list' ? 'matrix' : 'list'),
    [modes, setMode]
  );
}
