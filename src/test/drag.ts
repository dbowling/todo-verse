import { expect, fireEvent, waitFor } from 'storybook/test';

/** Waits until dnd-kit has shifted `element` out of the way, i.e. registered it as the drop target, so a
 * following `mouseUp` drops onto it. Under production React (`storybook build`, Chromatic) the pointer
 * move's re-render isn't flushed synchronously, so releasing straight after the move drops onto nothing.
 * dnd-kit sets a zero `translate3d(0px, 0px, …)` as soon as a drag starts, so wait for a non-zero one. */
export async function waitForDropTarget(element: Element) {
  await waitFor(() =>
    expect((element as HTMLElement).style.transform).toMatch(/translate3d\((?!0px, 0px)/)
  );
}

// The helpers below drive the sidebar/tag-filter drop-target play functions
// (`AppDndProvider`/`useDropTarget`), as opposed to `waitForDropTarget` above, which is specifically
// about the sortable-reorder transform. Every step is `await`ed, per `CONVERSION_SPEC.md` rule 6 —
// `npm test` runs development React (flushes synchronously), but `storybook build`/Chromatic run
// production React, which doesn't, so a following assertion racing an unflushed update is a real bug
// there even when it happens to pass here.

/** Starts a mouse drag on `element`, past the `MouseSensor`'s `distance: 2` activation constraint, and
 * waits for it to register as dragging (`sortable-item.css`'s `.is-dragging`, or the sidebar's own
 * `.c-sidebar-nav__item-wrap.is-dragging`). */
export async function startMouseDrag(element: Element) {
  const rect = element.getBoundingClientRect();
  const x = rect.x + 10;
  const y = rect.y + 5;

  fireEvent.mouseDown(element, { button: 0, clientX: x, clientY: y });
  fireEvent.mouseMove(document, { clientX: x, clientY: y + 10 });
  await waitFor(() => expect(element).toHaveClass('is-dragging'));
}

/** Moves an in-progress drag's pointer to `element`'s center, so collision detection can pick it up as
 * the current `over` target. Doesn't itself wait for anything — follow with `waitForDropHighlight` or
 * `waitForDropTarget` depending on what `element` is. */
export function moveMouseOver(element: Element) {
  const rect = element.getBoundingClientRect();
  fireEvent.mouseMove(document, {
    clientX: rect.x + rect.width / 2,
    clientY: rect.y + rect.height / 2
  });
}

/** Waits until `element` shows `useDropTarget`'s `is-drop-target` highlight class — the drop-target
 * equivalent of `waitForDropTarget`'s sortable-transform check, for elements that are targets rather
 * than (or in addition to) sortables: nav links, tag-filter chips, a sidebar project being dropped onto
 * rather than reordered. */
export async function waitForDropHighlight(element: Element) {
  await waitFor(() => expect(element).toHaveClass('is-drop-target'));
}

/** Ends a drag started with `startMouseDrag` by moving onto `element`, waiting for its drop-target
 * highlight, and releasing the mouse there. */
export async function dragOnto(element: Element) {
  moveMouseOver(element);
  await waitForDropHighlight(element);
  fireEvent.mouseUp(document);
}

// K5 (KB16): mid-drag helpers for the board's insertion line, which is only visible while the pointer is
// held down over a column (nothing to assert once released).

/** Moves an in-progress drag's pointer to an exact point, without releasing it. */
export function moveMouseToPoint(x: number, y: number) {
  fireEvent.mouseMove(document, { clientX: x, clientY: y });
}

/** Waits for the board's insertion line inside `column` to appear, returning it. Throws a plain `Error`
 * (never a failing `expect()`) inside the retry, per CONVERSION_SPEC.md rule 6. */
export async function waitForInsertionLine(column: Element): Promise<HTMLElement> {
  return waitFor(() => {
    const line = column.querySelector<HTMLElement>('[data-testid="kanban-insertion-line"]');
    if (!line || line.style.visibility === 'hidden') {
      throw new Error('insertion line not shown yet');
    }
    return line;
  });
}
