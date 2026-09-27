import type { ComponentType } from 'react';
import { useFlags } from '../../flags/useFlag';
import { pickViewComponent, type ViewRegistryEntry } from '../../flags/guards';

// F5 (FEATURE_FLAGS.md §4): "ViewOutlet's view registry accepts an optional flag and falls back to the
// list form when it's off." `ViewOutlet` renders each simple view through this — a thin React wrapper
// around `pickViewComponent` (`src/flags/guards.ts`), which is what's actually unit-tested (`guards.test.ts`);
// this component's own stories below cover the wiring (a real flag toggle re-rendering the right form),
// using fake `List`/`Alt` components since no real alternate view (K1's Kanban board) exists yet.
export interface GuardedViewProps extends ViewRegistryEntry<ComponentType> {}

export function GuardedView({ flag, List, Alt }: GuardedViewProps) {
  const flags = useFlags();
  const Component = pickViewComponent({ flag, List, Alt }, flags);
  return <Component />;
}

export default GuardedView;
