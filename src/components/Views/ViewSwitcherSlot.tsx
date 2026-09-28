import { useFlag } from '../../flags/useFlag';

// F5 (FEATURE_FLAGS.md §4): "the list header gets a slot for the List / Board (and later Matrix) switcher,
// rendered only when at least one alternative view's flag is on." Renders nothing real yet — K1
// (VIEWS_SPEC.md §1.6) shipped the Kanban board as its own sidebar item instead of a per-list switcher, so
// this stays a marker element rather than growing a real control (`SidebarNav`'s "Board" item and
// `ViewOutlet`'s `board` case are what actually show/hide the board). Kept so this guard point and its
// stories still exist for a future alternative view (e.g. Epic E's matrix) that *does* want a switcher.
// Wired into `AppMain`'s title section via its `switcherSlot` prop, passed only by the five views K0
// scopes an eventual board to (Inbox/Today/Upcoming/Anytime/Someday) — see e.g. `TodayView.tsx`.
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
