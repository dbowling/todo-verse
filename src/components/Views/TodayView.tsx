import { todayItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { useViewMode } from '../ViewSwitcher/ViewModeContext';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { KanbanBoard, groupIntoColumns } from '../KanbanBoard';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/today.hbs` + `../app/controllers/today.js`.
//
// K1/K2 (VIEWS_SPEC.md §1.6): `mode` (`useViewMode()`) picks List (this view's usual content) or Board
// in place of `ItemsList`; `hasContent` is forced `true` in Board mode so `AppMain` never shows the
// list's own empty-state placeholder underneath it. The board still reads straight off
// `useThings().data` here (K5 gives it memoized selectors and dispatches; this mockup does neither).
export function TodayView() {
  const { data, now } = useThings();
  const items = todayItems(data, now);
  const filtered = useFilterByTags(items);
  const [mode] = useViewMode();

  return (
    <AppMain
      folder="today"
      hasContent={mode === 'board' || items.length > 0}
      switcherSlot={<ViewSwitcherSlot />}
    >
      {selectBetween =>
        mode === 'board' ? (
          <KanbanBoard
            columns={groupIntoColumns(data, now)}
            data={data}
            now={now}
            currentColumn="today"
          />
        ) : (
          <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />
        )
      }
    </AppMain>
  );
}

export default TodayView;
