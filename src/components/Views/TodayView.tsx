import { todayItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { useViewMode } from '../ViewSwitcher/ViewModeContext';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { BoardPlaceholder } from './BoardPlaceholder';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/today.hbs` + `../app/controllers/today.js`.
//
// K1 (VIEWS_SPEC.md §1.6): `mode` (`useViewMode()`) picks List (this view's usual content) or Board (a
// placeholder for now — K2 fills it in) in place of `ItemsList`; `hasContent` is forced `true` in Board
// mode so `AppMain` never shows the list's own empty-state placeholder underneath it.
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
          <BoardPlaceholder />
        ) : (
          <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />
        )
      }
    </AppMain>
  );
}

export default TodayView;
