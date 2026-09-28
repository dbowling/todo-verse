import type { ReactNode } from 'react';
import { DndContext, closestCenter } from '@dnd-kit/core';
import { useSortableSensors } from '../hooks/useSortableSensors';
import { useAppDnd } from './AppDndProvider';

export interface DndScopeProps {
  children: ReactNode;
}

/**
 * Wraps a sortable region (`ItemsList`'s rows, `SidebarNav`'s projects). Under `AppDndProvider`, that
 * provider's own `DndContext` already covers the whole app (so a drag can cross from one region into
 * another), so `DndScope` is a pass-through there. Used stand-alone — a component's own story, with no
 * `AppDndProvider` ancestor — there is no app-wide `DndContext` to join, so `DndScope` supplies a local
 * one (plain `closestCenter`, no drop-target awareness) purely so reordering still works.
 */
export function DndScope({ children }: DndScopeProps) {
  const app = useAppDnd();
  const sensors = useSortableSensors();

  if (app) {
    return <>{children}</>;
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter}>
      {children}
    </DndContext>
  );
}

export default DndScope;
