// Custom `CollisionDetection` for the shared `AppDndProvider` `DndContext` (WP3). Two dnd-kit pitfalls
// this exists to avoid:
//  - `closestCenter` alone would let a dragged list row register a "hit" on a droppable in a totally
//    unrelated sortable container (e.g. the sidebar) just because it's the geometrically nearest
//    element, corrupting reorder. Restricting it to the active item's own sortable container id fixes
//    that ("closestCenter must not pick targets across lists" in the WP3 brief).
//  - a sidebar project row is *both* a sortable (for reordering the sidebar) and a drop target (`{type:
//    'project', projectId}`, for list rows dropped onto it). When the thing being dragged is itself a
//    sidebar project, that project-drop-target reading must be suppressed — dragging one sidebar project
//    over another is a reorder, never a "move into project" — hence excluding `type: 'project'` targets
//    whenever the drag's `source.origin` is `'sidebar'`.
import {
  pointerWithin,
  closestCenter,
  type CollisionDetection,
  type DroppableContainer
} from '@dnd-kit/core';
import type { DndData } from './types';

function dataOf(container: DroppableContainer): DndData | undefined {
  return container.data.current as DndData | undefined;
}

function sortableContainerId(data: Record<string, unknown> | null | undefined): unknown {
  const sortable = data?.sortable as { containerId?: unknown } | undefined;
  return sortable?.containerId;
}

export const appCollisionDetection: CollisionDetection = args => {
  const { active, droppableContainers } = args;
  const source = (active.data.current as DndData | undefined)?.source;

  const targetContainers = droppableContainers.filter(container => {
    const data = dataOf(container);
    if (!data?.target) {
      return false;
    }
    if (source?.origin === 'sidebar' && data.target.type === 'project') {
      return false;
    }
    return true;
  });

  const targetHits = pointerWithin({ ...args, droppableContainers: targetContainers });
  if (targetHits.length > 0) {
    return targetHits;
  }

  const activeContainerId = sortableContainerId(active.data.current);
  if (activeContainerId === undefined) {
    return [];
  }

  const sameContainer = droppableContainers.filter(
    container => sortableContainerId(container.data.current) === activeContainerId
  );
  if (sameContainer.length === 0) {
    return [];
  }

  return closestCenter({ ...args, droppableContainers: sameContainer });
};

export default appCollisionDetection;
