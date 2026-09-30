import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  DragOverlay,
  type DragCancelEvent,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent
} from '@dnd-kit/core';
import { useItemSelector, useThings } from '../state';
import type { Item } from '../models/types';
import { useSortableSensors } from '../hooks/useSortableSensors';
import { DragPreview } from '../components/DragPreview';
import { appCollisionDetection } from './collision';
import {
  computeBoardDropPosition,
  boardColumnIdOfTarget,
  sameBoardDropSlot,
  upcomingHonoursPosition,
  type BoardDropSlot
} from './boardPosition';
import { executeDrop, resolveDragIds, resolveDrop } from './resolveDrop';
import type { DropEffect, DropHandlers, DropUi } from './resolveDrop';
import type { DndData, DragSource, DropTarget } from './types';

// The app-wide drag-and-drop provider: one real `DndContext` shared by every sortable list (list
// rows, sidebar projects) and every drop target (sidebar nav links, sidebar project rows, tag filter
// chips), so a drag can start in one region and end in another. `DndScope` (see `DndScope.tsx`) is what
// lets `ItemsList`/`SidebarNav` keep working stand-alone (in stories, without this provider): it renders
// its own local `DndContext` only when this one isn't present.
//
// `AppContainer` does the wiring (which `handlers`/`ui` implementations to pass) — this component only
// takes them as props so stories can pass `vi.fn()`/`fn()` spies directly.

export interface AppDndContextValue {
  /** The item currently being dragged, or `null` between drags. */
  active: DragSource | null;
  /** The ids the current drag operates on — the whole selection if the dragged item is part of it,
   * otherwise just the dragged item (`resolveDragIds`, snapshotted at drag start). Empty when not
   * dragging. */
  dragIds: string[];
  /** What dropping the current drag onto `target` would do, without doing it — used by `useDropTarget`
   * to show `is-drop-invalid` while hovering. */
  validity(target: DropTarget): 'valid' | 'invalid' | 'noop';
  /** K5 (KB16): where a board drag hovering a column would land, computed by the same
   * `computeBoardDropPosition` the drop uses; `null` when there's nothing to show (no board drag, Done,
   * an invalid/no-op drop, an Upcoming drop the date picker places). */
  boardSlot: BoardDropSlot | null;
}

const AppDndContext = createContext<AppDndContextValue | null>(null);

/** `null` outside `AppDndProvider` (e.g. a component's stand-alone story) — callers decide what that
 * means for them (`useDropTarget` disables the droppable; `DndScope` supplies its own `DndContext`). */
export function useAppDnd(): AppDndContextValue | null {
  return useContext(AppDndContext);
}

export interface AppDndProviderProps {
  handlers: DropHandlers;
  ui: DropUi;
  children: ReactNode;
}

export function AppDndProvider({ handlers, ui, children }: AppDndProviderProps) {
  const { data, now } = useThings();
  const itemSelector = useItemSelector();
  const sensors = useSortableSensors();

  const [active, setActive] = useState<DragSource | null>(null);
  const [dragIds, setDragIds] = useState<string[]>([]);

  const [boardSlot, setBoardSlot] = useState<BoardDropSlot | null>(null);

  function resetDrag() {
    setActive(null);
    setDragIds([]);
    setBoardSlot(null);
  }

  // Only state-updates when the slot changes, so a pointer move within one slot re-renders nothing.
  function updateBoardSlot(event: DragMoveEvent | DragOverEvent) {
    setBoardSlot(previous => {
      const next = computeBoardSlot(event);
      return sameBoardDropSlot(previous, next) ? previous : next;
    });
  }

  function computeBoardSlot(event: DragMoveEvent | DragOverEvent): BoardDropSlot | null {
    const source = (event.active.data.current as DndData | undefined)?.source;
    const target = (event.over?.data.current as DndData | undefined)?.target;
    // Done sorts by processed date: its column highlight is enough.
    if (source?.origin !== 'board' || !target || target.type === 'logbook' || !dragIds.length) {
      return null;
    }
    const columnId = boardColumnIdOfTarget(target);
    const position = computeBoardDropPosition(event, target, dragIds);
    if (!columnId || !position) {
      return null;
    }
    const resolution = resolveDrop(dragIds, target, data, now);
    if (resolution.kind === 'noop' || resolution.kind === 'reject') {
      return null;
    }
    if (target.type === 'upcoming') {
      const all: Item[] = [...data.tasks, ...data.projects];
      const lookup = (id: string) => all.find(item => item.id === id);
      const dragged = dragIds.map(lookup).filter((item): item is Item => !!item);
      if (!upcomingHonoursPosition(position, dragged, lookup)) {
        return null;
      }
    }
    return { columnId, position };
  }

  function handleDragStart(event: DragStartEvent) {
    const source = (event.active.data.current as DndData | undefined)?.source ?? null;
    setActive(source);
    setDragIds(source ? resolveDragIds(source.itemId, itemSelector.items) : []);
  }

  function onApplied(effect: DropEffect | { type: 'setWhen' }, ids: string[]) {
    // Trash/complete take the dropped items out of the current view; leaving them selected (or the
    // selection-mode toolbar open for a now-empty selection) would dangle.
    if (effect.type !== 'delete' && effect.type !== 'complete') {
      return;
    }
    if (itemSelector.selectionMode) {
      itemSelector.exitSelectionMode();
    } else {
      itemSelector.deselect(...ids);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const source = (event.active.data.current as DndData | undefined)?.source;
    const target = (event.over?.data.current as DndData | undefined)?.target;
    const ids = dragIds;
    resetDrag();

    // No `target`: either dropped nowhere, or dropped on a plain sortable slot (a reorder), which the
    // list/sidebar's own `useDndMonitor` handles — nothing for the app-level drop logic to do.
    if (!source || !target || ids.length === 0) {
      return;
    }

    // K5 (VIEWS_SPEC.md §1.3, KB16): a board card dropped on another column carries the drop's position
    // (the neighbours it landed between), computed from this same event — `undefined` for every other
    // drag origin (the sidebar/list never position a drop).
    const position =
      source.origin === 'board' ? computeBoardDropPosition(event, target, ids) : undefined;

    const resolution = resolveDrop(ids, target, data, now, position);
    executeDrop(resolution, handlers, ui, onApplied);
  }

  function handleDragCancel(_event: DragCancelEvent) {
    resetDrag();
  }

  const validity = useCallback(
    (target: DropTarget): 'valid' | 'invalid' | 'noop' => {
      if (dragIds.length === 0) {
        return 'noop';
      }
      const resolution = resolveDrop(dragIds, target, data, now);
      if (resolution.kind === 'reject') {
        return 'invalid';
      }
      if (resolution.kind === 'noop') {
        return 'noop';
      }
      return 'valid';
    },
    [dragIds, data, now]
  );

  const contextValue: AppDndContextValue = { active, dragIds, validity, boardSlot };

  return (
    <AppDndContext.Provider value={contextValue}>
      <DndContext
        sensors={sensors}
        collisionDetection={appCollisionDetection}
        onDragStart={handleDragStart}
        onDragMove={updateBoardSlot}
        onDragOver={updateBoardSlot}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        {children}
        {createPortal(
          <DragOverlay dropAnimation={null}>
            {active ? <DragPreview ids={dragIds} /> : null}
          </DragOverlay>,
          document.body
        )}
      </DndContext>
    </AppDndContext.Provider>
  );
}

export default AppDndProvider;
