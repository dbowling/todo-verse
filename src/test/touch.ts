import { fireEvent } from 'storybook/test';

// Shared helper for touch interaction play functions (`MOBILE_SPEC.md` §6, "Touch interaction tests").
// A real touch tap on iOS fires `pointerdown` → `pointerup` → `click`, and only the pointer events carry
// `pointerType: 'touch'` — the `click` that follows is a plain `MouseEvent` with no `pointerType` at all.
// Component code that needs to tell a touch tap from a mouse click therefore reads `pointerType` off the
// preceding `pointerdown` (see the comment in `AppMain.tsx` this spec quotes), not off the click itself.

export interface TapOptions extends PointerEventInit {}

/** Dispatches `pointerdown` → `pointerup` → `click` on `element`, with `pointerType: 'touch'` on the
 * pointer events, simulating a touch tap for play-function assertions. */
export function tap(element: Element, options: TapOptions = {}) {
  const pointerInit: PointerEventInit = {
    pointerType: 'touch',
    isPrimary: true,
    bubbles: true,
    cancelable: true,
    ...options
  };

  fireEvent.pointerDown(element, pointerInit);
  fireEvent.pointerUp(element, pointerInit);
  fireEvent.click(element, { bubbles: true, cancelable: true });
}
