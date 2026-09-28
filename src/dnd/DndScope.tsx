import type { ReactNode } from 'react';
import { DndContext } from '@dnd-kit/core';
import { useSortableSensors } from '../hooks/useSortableSensors';
import { useAppDnd } from './AppDndProvider';
import { restrictedClosestCenter } from './collision';

export interface DndScopeProps {
  children: ReactNode;
}

/**
 * Wraps a sortable region (`ItemsList`'s rows, `SidebarNav`'s projects, `KanbanBoard`'s columns). Under
 * `AppDndProvider`, that provider's own `DndContext` already covers the whole app (so a drag can cross
 * from one region into another), so `DndScope` is a pass-through there. Used stand-alone — a component's
 * own story, with no `AppDndProvider` ancestor — there is no app-wide `DndContext` to join, so `DndScope`
 * supplies a local one purely so reordering still works: `restrictedClosestCenter` (`collision.ts`), not
 * a plain `closestCenter`, because `KanbanBoard`'s stand-alone story mounts several `SortableContext`s at
 * once (one per column) — a plain, unrestricted `closestCenter` would let a drag inside one column pick
 * the nearest droppable from a completely different one.
 */
export function DndScope({ children }: DndScopeProps) {
  const app = useAppDnd();
  const sensors = useSortableSensors();

  if (app) {
    return <>{children}</>;
  }

  return (
    <DndContext sensors={sensors} collisionDetection={restrictedClosestCenter}>
      {children}
    </DndContext>
  );
}

export default DndScope;
