// K5 (VIEWS_SPEC.md §1.10, KB17): the board/list move-key shortcuts (I/T/U/A/S/D) must never fire while
// the user is typing -- an input, a textarea, a `contentEditable` element (e.g. a rich-text notes field)
// focused, or any other focus target whose own keystrokes should win. Kept as a small standalone
// predicate (rather than inlined at each call site) so it's unit-testable on its own.

/** Whether `element` is somewhere text is typed into -- an `<input>`, `<textarea>`, `<select>`, or a
 * `contentEditable` node. `null` (nothing focused, or focus is on `document.body`) is not a typing
 * target. */
export function isTypingTarget(element: Element | null): boolean {
  if (!element) {
    return false;
  }

  const tag = element.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }

  return (element as HTMLElement).isContentEditable;
}

export default isTypingTarget;
