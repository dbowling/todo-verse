import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Importance } from './matrixModel';

// E2 (VIEWS_SPEC.md §2.6, EM13): until E4 adds `importance` to the data model, the matrix reads it from
// this mock context. It is plain React state — never persisted, never synced, gone on reload — seeded with
// a sample map keyed by fixture ids (most items are left undecided, so the Unsorted tray has work to do).
// E6 deletes this file and reads `item.importance` instead.

/** Sample importance for `src/fixtures/sampleData.ts`. Anything not listed is undecided (`null`). */
export const sampleImportance: Record<string, Importance> = {
  tsktaxdocs00000: 'committed',
  tskstandup00000: 'important',
  tskdentist00000: 'important',
  tskrenewpass000: 'important',
  prjwebsite00000: 'important',
  tskwireframes00: 'important',
  tskbirthday0000: 'notImportant',
  tskreadhabits00: 'notImportant',
  tskwatchshow000: 'notImportant'
};

export interface MockImportanceContextValue {
  importanceOf(id: string): Importance;
  setImportance(changes: Record<string, Importance>): void;
}

const noopValue: MockImportanceContextValue = {
  importanceOf: id => sampleImportance[id] ?? null,
  setImportance: () => {}
};

const MockImportanceContext = createContext<MockImportanceContextValue>(noopValue);

export interface MockImportanceProviderProps {
  /** Starting values; defaults to `sampleImportance`. */
  initial?: Record<string, Importance>;
  children: ReactNode;
}

export function MockImportanceProvider({
  initial = sampleImportance,
  children
}: MockImportanceProviderProps) {
  const [map, setMap] = useState<Record<string, Importance>>(initial);

  const setImportance = useCallback((changes: Record<string, Importance>) => {
    setMap(previous => ({ ...previous, ...changes }));
  }, []);

  const value = useMemo<MockImportanceContextValue>(
    () => ({ importanceOf: id => map[id] ?? null, setImportance }),
    [map, setImportance]
  );

  return <MockImportanceContext.Provider value={value}>{children}</MockImportanceContext.Provider>;
}

/** Outside a provider this is read-only over `sampleImportance` (drops do nothing), so a component that
 * renders the matrix never crashes for lack of one. */
export function useMockImportance(): MockImportanceContextValue {
  return useContext(MockImportanceContext);
}
