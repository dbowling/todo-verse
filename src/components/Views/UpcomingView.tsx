import { upcomingGroup, upcomingItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { groupPreserveOrder } from './viewHelpers';

// Ports `../app/templates/upcoming.hbs` + `../app/controllers/upcoming.js`.
//
// K1 rework (VIEWS_SPEC.md §1.6, KB3): see `TodayView.tsx` — always renders the list now.
export function UpcomingView() {
  const { data, now } = useThings();
  const items = upcomingItems(data, now);
  const filtered = useFilterByTags(items);

  const sorted = [...filtered].sort(
    (a, b) => (a.upcomingAt?.getTime() ?? 0) - (b.upcomingAt?.getTime() ?? 0)
  );
  const groups = groupPreserveOrder(sorted, upcomingGroup);

  return (
    <AppMain folder="upcoming" hasContent={items.length > 0} switcherSlot={<ViewSwitcherSlot />}>
      {selectBetween => (
        <>
          {groups.map(([groupName, groupItems]) => (
            <div className="c-folder__group" key={groupName}>
              <div className="c-folder__group-title">
                <div className="c-folder__group-title-inner">
                  <div className="c-folder__group-text">{groupName}</div>
                </div>
              </div>

              <ItemsList items={groupItems} isSortable={false} selectBetween={selectBetween} />
            </div>
          ))}
        </>
      )}
    </AppMain>
  );
}

export default UpcomingView;
