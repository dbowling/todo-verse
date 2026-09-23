import { useEffect, useRef } from 'react';

/**
 * Ports `../app/mixins/outside-click.js`: listens for `mousedown` in the capture phase and invokes
 * `onOutsideClick` when the event target is outside the returned ref's element.
 */
export function useOutsideClick<T extends HTMLElement>(
  onOutsideClick: (event: MouseEvent) => void,
  enabled = true
) {
  const ref = useRef<T | null>(null);
  const handlerRef = useRef(onOutsideClick);
  handlerRef.current = onOutsideClick;

  useEffect(() => {
    if (!enabled) {
      return;
    }

    function handleOutsideClick(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        handlerRef.current(event);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick, true);
    return () => document.removeEventListener('mousedown', handleOutsideClick, true);
  }, [enabled]);

  return ref;
}
