import { todayItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { EisenhowerMatrix, useIsMatrixShown } from '../EisenhowerMatrix';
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
  const matrixShown = useIsMatrixShown('today');

  // E2 (VIEWS_SPEC.md §2.6, EM9): with the List / Matrix toggle on Matrix, the grid replaces the list
  // below the tag filters and shows this list's items (`matrixListItems`), after the tags filter.
  return (
    <AppMain
      folder="today"
      hasContent={items.length > 0 || matrixShown}
      switcherSlot={<ViewSwitcherSlot />}
    >
      {selectBetween =>
        matrixShown ? (
          <EisenhowerMatrix items={filtered} data={data} now={now} />
        ) : (
          <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />
        )
      }
    </AppMain>
  );
}

export default TodayView;
