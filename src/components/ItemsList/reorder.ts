import { arrayMove } from '@dnd-kit/sortable';

// E5 (VIEWS_SPEC.md §2.5, DATA_MODEL §3.3): what a drop of `activeId` onto `overId` reorders in a list of
// `itemIds` (in display order). Without `groupIds` the whole list is reordered. With it, a drop across a
// group boundary is refused (`null`: the row snaps back), and inside a group only that group's ids are
// reordered, so `reorderKeys` sees a list that is already in key order except for the dragged item and
// changes just its `order`, however the display sort interleaves the groups' keys.
export function planReorder(
  itemIds: string[],
  activeId: string,
  overId: string,
  groupIds?: Map<string, unknown>
): string[] | null {
  let ids = itemIds;
  if (groupIds) {
    const group = groupIds.get(activeId);
    if (group !== groupIds.get(overId)) {
      return null;
    }
    ids = itemIds.filter(id => groupIds.get(id) === group);
  }
  const oldIndex = ids.indexOf(activeId);
  const newIndex = ids.indexOf(overId);
  if (oldIndex === -1 || newIndex === -1) {
    return null;
  }
  return arrayMove(ids, oldIndex, newIndex);
}
