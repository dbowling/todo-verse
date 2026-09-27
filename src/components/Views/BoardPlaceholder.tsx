// K1 (VIEWS_SPEC.md §1.6, ROADMAP K1): a stand-in for the Kanban board while it doesn't exist yet, shown
// in the five views' content area (in place of `ItemsList`) once the switcher's mode is "board". K2
// replaces every usage of this with the real `KanbanBoard`.
export function BoardPlaceholder() {
  return <div className="c-board-placeholder">Board view is coming soon.</div>;
}

export default BoardPlaceholder;
