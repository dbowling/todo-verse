import { inboxItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { useViewMode } from '../ViewSwitcher/ViewModeContext';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { KanbanBoard, groupIntoColumns } from '../KanbanBoard';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/inbox.hbs` + `../app/controllers/inbox.js`.
//
// K1/K2 (VIEWS_SPEC.md §1.6): see `TodayView.tsx` for the List/Board mode switch.
export function InboxView() {
  const { data, now } = useThings();
  const items = inboxItems(data, now);
  const filtered = useFilterByTags(items);
  const [mode] = useViewMode();

  return (
    <AppMain
      folder="inbox"
      hasContent={mode === 'board' || items.length > 0}
      switcherSlot={<ViewSwitcherSlot />}
    >
      {selectBetween =>
        mode === 'board' ? (
          <KanbanBoard
            columns={groupIntoColumns(data, now)}
            data={data}
            now={now}
            currentColumn="inbox"
          />
        ) : (
          <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />
        )
      }
    </AppMain>
  );
}

export default InboxView;
