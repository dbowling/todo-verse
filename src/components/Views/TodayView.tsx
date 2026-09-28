import { todayItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/today.hbs` + `../app/controllers/today.js`.
//
// K1 rework (VIEWS_SPEC.md §1.6, KB3): the Kanban board moved to its own sidebar item/view (`BoardView`)
// instead of a per-list List/Board switcher, so this always renders its list — see `git log` for the K1/K2
// mockup this replaces.
export function TodayView() {
  const { data, now } = useThings();
  const items = todayItems(data, now);
  const filtered = useFilterByTags(items);

  return (
    <AppMain folder="today" hasContent={items.length > 0} switcherSlot={<ViewSwitcherSlot />}>
      {selectBetween => <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />}
    </AppMain>
  );
}

export default TodayView;
