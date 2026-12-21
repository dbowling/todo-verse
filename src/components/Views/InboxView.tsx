import { inboxItems } from '../../models/selectors';
import { areaIdsOf } from '../../models/focus';
import { useFocus } from '../../focus';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { EisenhowerMatrix, useIsMatrixShown } from '../EisenhowerMatrix';
import { InboxAreaHint } from '../InboxAreaHint';
import { ItemsList } from '../ItemsList';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/inbox.hbs` + `../app/controllers/inbox.js`.
//
// K1 rework (VIEWS_SPEC.md §1.6, KB3): see `TodayView.tsx` — always renders the list now.
// AF6: a focused Inbox ends with the "without an area" hint (`InboxAreaHint`).
export function InboxView() {
  const { data, now } = useThings();
  const { focus } = useFocus();
  const items = inboxItems(data, now, focus);
  const filtered = useFilterByTags(items);
  const matrixShown = useIsMatrixShown('inbox');

  // AF6 (AO21): focused only. Focus is strict, so active Inbox to-dos with no area at all are hidden above;
  // the hint below the list says so. Nothing with Focus on All (the Inbox already shows them).
  const unassigned =
    focus === 'all' ? [] : inboxItems(data, now).filter(task => areaIdsOf(task, data).length === 0);

  // E2: see `TodayView.tsx` — the matrix replaces the list when the toggle says so.
  return (
    <AppMain
      folder="inbox"
      hasContent={items.length > 0 || matrixShown || unassigned.length > 0}
      switcherSlot={<ViewSwitcherSlot />}
    >
      {selectBetween =>
        matrixShown ? (
          <EisenhowerMatrix items={filtered} data={data} now={now} />
        ) : (
          <>
            <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />

            {unassigned.length > 0 && (
              <InboxAreaHint
                items={unassigned}
                focusedAreaId={focus}
                selectBetween={selectBetween}
              />
            )}
          </>
        )
      }
    </AppMain>
  );
}

export default InboxView;
