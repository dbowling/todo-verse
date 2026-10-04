import { inboxItems } from '../../models/selectors';
import { useFocus } from '../../focus';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { EisenhowerMatrix, useIsMatrixShown } from '../EisenhowerMatrix';
import { ItemsList } from '../ItemsList';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/inbox.hbs` + `../app/controllers/inbox.js`.
//
// K1 rework (VIEWS_SPEC.md §1.6, KB3): see `TodayView.tsx` — always renders the list now.
export function InboxView() {
  const { data, now } = useThings();
  const { focus } = useFocus();
  const items = inboxItems(data, now, focus);
  const filtered = useFilterByTags(items);
  const matrixShown = useIsMatrixShown('inbox');

  // E2: see `TodayView.tsx` — the matrix replaces the list when the toggle says so.
  return (
    <AppMain
      folder="inbox"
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

export default InboxView;
