import { describe, expect, it } from 'vitest';
import { isTypingTarget } from './isTypingTarget';

// Node environment here (`vite.config.ts`'s `unit` project) — no real DOM, so these are plain objects
// shaped like the bits of `Element`/`HTMLElement` the function actually reads, not real nodes.
function fakeElement(tagName: string, isContentEditable = false): Element {
  return { tagName, isContentEditable } as unknown as Element;
}

describe('isTypingTarget', () => {
  it('is false for null', () => {
    expect(isTypingTarget(null)).toBe(false);
  });

  it('is false for a plain div', () => {
    expect(isTypingTarget(fakeElement('DIV'))).toBe(false);
  });

  it('is true for an input, textarea and select', () => {
    expect(isTypingTarget(fakeElement('INPUT'))).toBe(true);
    expect(isTypingTarget(fakeElement('TEXTAREA'))).toBe(true);
    expect(isTypingTarget(fakeElement('SELECT'))).toBe(true);
  });

  it('is true for a contentEditable element', () => {
    expect(isTypingTarget(fakeElement('DIV', true))).toBe(true);
  });
});
