import { useFocus } from '../../focus';
import { useTagsFilter, useThings } from '../../state';
import { filterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { KanbanBoard, groupIntoColumns } from '../KanbanBoard';

// K1 (VIEWS_SPEC.md §1.6, KB3): the Kanban board's own sidebar item/view — no switcher, no `currentColumn`
// (K2 dropped that concept). Header: title "Board" plus the tags filter (KB9), applied to every column
// (`filterByTags`, the pure half of `useFilterByTags` — each column's items are filtered individually
// rather than the flattened `ThingsData`, since `groupIntoColumns` already decides which item belongs in
// which column). Always `hasContent`: an empty board (all columns empty) still shows its column chrome,
// not the generic list placeholder.
export function BoardView() {
  const { data, now } = useThings();
  const tagsFilter = useTagsFilter();
  const { focus } = useFocus();

  const columns = groupIntoColumns(data, now, focus).map(column => ({
    ...column,
    items: filterByTags(column.items, tagsFilter)
  }));

  return (
    <AppMain folder="board" hasContent>
      {() => <KanbanBoard columns={columns} data={data} now={now} />}
    </AppMain>
  );
}

export default BoardView;
