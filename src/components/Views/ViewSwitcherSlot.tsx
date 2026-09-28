import { useFlag } from '../../flags/useFlag';
import { useThings } from '../../state';
import { ListMatrixToggle, isMatrixListView } from '../EisenhowerMatrix';

// F5 (FEATURE_FLAGS.md §4): "the list header gets a slot for the List / Board (and later Matrix) switcher,
// rendered only when at least one alternative view's flag is on." K1 (VIEWS_SPEC.md §1.6) shipped the
// Kanban board as its own sidebar item instead of a per-list switcher, so with only `view.kanban` on the
// slot stays a marker element (`SidebarNav`'s "Board" item and `ViewOutlet`'s `board` case are what
// actually show/hide the board).
//
// E2 (VIEWS_SPEC.md §2.6, EM9): the Eisenhower matrix *is* a per-list switcher — with `view.eisenhower` on,
// the slot holds the List / Matrix segmented control, on the five lists that have one (Inbox, Today,
// Upcoming, Anytime, Someday). Wired into `AppMain`'s title section via its `switcherSlot` prop (passed by
// those five views — see e.g. `TodayView.tsx`) and, on compact, into `AppHeader` (`AppContainer.tsx`).
export function ViewSwitcherSlot() {
  const kanbanOn = useFlag('view.kanban');
  const eisenhowerOn = useFlag('view.eisenhower');
  const { view } = useThings();

  if (!kanbanOn && !eisenhowerOn) return null;

  const toggleView = eisenhowerOn && isMatrixListView(view) ? view : null;

  return (
    <div
      className="c-view-switcher-slot"
      data-testid="view-switcher-slot"
      aria-hidden={toggleView ? undefined : true}
    >
      {toggleView && <ListMatrixToggle view={toggleView} />}
    </div>
  );
}

export default ViewSwitcherSlot;
