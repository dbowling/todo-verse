import { useFlag } from '../../flags/useFlag';

// F5 (FEATURE_FLAGS.md §4): "the list header gets a slot for the List / Board (and later Matrix) switcher,
// rendered only when at least one alternative view's flag is on." Renders nothing real yet — K1 (the
// Kanban board) fills this in; today it's just a marker element so the guard itself is visible/testable
// (`ViewSwitcherSlot.stories.tsx`) ahead of there being any real switcher control to show. Wired into
// `AppMain`'s title section via its `switcherSlot` prop, passed only by the five views K0 scopes an
// eventual board to (Inbox/Today/Upcoming/Anytime/Someday) — see e.g. `TodayView.tsx`.
export function ViewSwitcherSlot() {
  // Once the Eisenhower matrix (Epic E) adds its own switcher option, this becomes
  // `useFlag('view.kanban') || useFlag('view.eisenhower')` — either alternative is enough to justify the
  // slot existing at all.
  const kanbanOn = useFlag('view.kanban');
  if (!kanbanOn) return null;

  return (
    <div className="c-view-switcher-slot" data-testid="view-switcher-slot" aria-hidden="true" />
  );
}

export default ViewSwitcherSlot;
