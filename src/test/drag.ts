import { expect, waitFor } from 'storybook/test';

/** Waits until dnd-kit has shifted `element` out of the way, i.e. registered it as the drop target, so a
 * following `mouseUp` drops onto it. Under production React (`storybook build`, Chromatic) the pointer
 * move's re-render isn't flushed synchronously, so releasing straight after the move drops onto nothing.
 * dnd-kit sets a zero `translate3d(0px, 0px, …)` as soon as a drag starts, so wait for a non-zero one. */
export async function waitForDropTarget(element: Element) {
  await waitFor(() =>
    expect((element as HTMLElement).style.transform).toMatch(/translate3d\((?!0px, 0px)/)
  );
}
