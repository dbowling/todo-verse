import { useFlag } from '../../flags/useFlag';
import { ViewSwitcher } from '../ViewSwitcher';
import { useViewMode } from '../ViewSwitcher/ViewModeContext';

// F5 (FEATURE_FLAGS.md §4): "the list header gets a slot for the List / Board (and later Matrix) switcher,
// rendered only when at least one alternative view's flag is on." K1 (VIEWS_SPEC.md §1.6) fills this in
// with the real segmented control; the wrapper div and its `data-testid` (kept from F5) are what the
// `.c-folder__title-section` CSS hook (`view-switcher.css`) positions and hides on compact. Wired into
// `AppMain`'s title section via its `switcherSlot` prop, and into `AppContainer`'s compact `AppHeader` --
// both read the same view's mode from `useViewMode()` (`ViewModeContext.tsx`), so the two never disagree
// even though only one is ever visible at a time (see `view-switcher.css`). Passed only by the five
// views K0 scopes an eventual board to (Inbox/Today/Upcoming/Anytime/Someday) — see e.g. `TodayView.tsx`.
export function ViewSwitcherSlot() {
  // Once the Eisenhower matrix (Epic E) adds its own switcher option, this becomes
  // `useFlag('view.kanban') || useFlag('view.eisenhower')` — either alternative is enough to justify the
  // slot existing at all.
  const kanbanOn = useFlag('view.kanban');
  const [mode, setMode] = useViewMode();

  if (!kanbanOn) return null;

  return (
    <div className="c-view-switcher-slot" data-testid="view-switcher-slot">
      <ViewSwitcher value={mode} onChange={setMode} />
    </div>
  );
}

export default ViewSwitcherSlot;
