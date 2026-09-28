import { inboxItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/inbox.hbs` + `../app/controllers/inbox.js`.
//
// K1 rework (VIEWS_SPEC.md §1.6, KB3): see `TodayView.tsx` — always renders the list now.
export function InboxView() {
  const { data, now } = useThings();
  const items = inboxItems(data, now);
  const filtered = useFilterByTags(items);

  return (
    <AppMain folder="inbox" hasContent={items.length > 0} switcherSlot={<ViewSwitcherSlot />}>
      {selectBetween => <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />}
    </AppMain>
  );
}

export default InboxView;
