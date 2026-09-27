import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useThings } from '../../state';
import type { View } from '../../models/types';

export type ViewMode = 'list' | 'board';

interface ViewModeContextValue {
  modes: Record<string, ViewMode>;
  setMode: (key: string, mode: ViewMode) => void;
}

const ViewModeContext = createContext<ViewModeContextValue | null>(null);

// K1 (VIEWS_SPEC.md §1.6, KB4): the switcher's List/Board mode is client-only UI state
// (DATA_MODEL.md §4), never synced. This provider is the mockup's whole implementation of "remembered
// per list" (KB4 says "per list, per device" — K7 adds the "per device" persistence later without
// changing this hook's shape): one `ViewMode` per view key, held only for as long as the app stays
// mounted. Mounted once, high in the tree (`ThingsApp.tsx`, and the global Storybook decorator), so the
// two places a view's switcher can render — `AppMain`'s title-section slot (regular layout) and
// `AppContainer`'s compact `AppHeader` slot — always agree on the current view's mode.
export function ViewModeProvider({ children }: { children: ReactNode }) {
  const [modes, setModes] = useState<Record<string, ViewMode>>({});

  const setMode = useCallback((key: string, mode: ViewMode) => {
    setModes(prev => (prev[key] === mode ? prev : { ...prev, [key]: mode }));
  }, []);

  return <ViewModeContext.Provider value={{ modes, setMode }}>{children}</ViewModeContext.Provider>;
}

function viewKey(view: View): string {
  return typeof view === 'string' ? view : `project:${view.project}`;
}

/** The current view's List/Board mode plus a setter, backed by `ViewModeProvider`. Every call site reads
 * `useThings().view` itself, so `ViewSwitcherSlot` and its view (e.g. `TodayView`) always land on the
 * same key without passing it explicitly. */
export function useViewMode(): [ViewMode, (mode: ViewMode) => void] {
  const { view } = useThings();
  const key = viewKey(view);
  const ctx = useContext(ViewModeContext);

  if (!ctx) {
    throw new Error('useViewMode must be used within a <ViewModeProvider>');
  }

  const mode = ctx.modes[key] ?? 'list';
  const setMode = useCallback((next: ViewMode) => ctx.setMode(key, next), [ctx, key]);
  return [mode, setMode];
}
