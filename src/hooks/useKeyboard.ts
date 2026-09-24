import { useEffect, useRef } from 'react';

// Small replacement for `ember-keyboard`'s `keyDown('shift+Slash')` / `keyUp('Enter')` style bindings
// (see e.g. `../app/components/app-container.js`, `app-main.js`, `modal-dialog.js`, `text-input.js`,
// `tags-field.js`). A combo is `[modifier+]*<KeyboardEvent.code>`, e.g. `'KeyN'`, `'shift+Slash'`,
// `'Escape'`, `'ArrowDown+shift'`, `'cmd+KeyA'`. Modifiers: `shift`, `alt`, `ctrl`, `cmd` (matches
// either `metaKey` or `ctrlKey`, so shortcuts work the same on macOS and Windows/Linux).

export type KeyboardHandler = (event: KeyboardEvent) => void;
export type KeyBindings = Record<string, KeyboardHandler>;

interface ParsedCombo {
  code: string;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  cmd: boolean;
}

function parseCombo(combo: string): ParsedCombo {
  const parts = combo.split('+');
  const code = parts.pop() ?? '';
  const modifiers = new Set(parts.map(part => part.toLowerCase()));

  return {
    code,
    shift: modifiers.has('shift'),
    alt: modifiers.has('alt'),
    ctrl: modifiers.has('ctrl'),
    cmd: modifiers.has('cmd')
  };
}

function matchesCombo(event: KeyboardEvent, combo: ParsedCombo): boolean {
  if (event.code !== combo.code) {
    return false;
  }
  if (event.shiftKey !== combo.shift) {
    return false;
  }
  if (event.altKey !== combo.alt) {
    return false;
  }

  if (combo.cmd) {
    return event.metaKey || event.ctrlKey;
  }

  return event.metaKey === false && event.ctrlKey === combo.ctrl;
}

export interface UseKeyboardOptions {
  /** Which DOM event to listen for. Defaults to `'keydown'`. */
  type?: 'keydown' | 'keyup';
  /** Set to `false` to stop listening (mirrors ember-keyboard's `keyboardActivated`). */
  enabled?: boolean;
}

/** Registers global key-combo handlers for the lifetime of the component. */
export function useKeyboard(
  bindings: KeyBindings,
  { type = 'keydown', enabled = true }: UseKeyboardOptions = {}
) {
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    if (!enabled) {
      return;
    }

    function onKeyEvent(event: KeyboardEvent) {
      for (const [combo, handler] of Object.entries(bindingsRef.current)) {
        if (matchesCombo(event, parseCombo(combo))) {
          handler(event);
        }
      }
    }

    document.addEventListener(type, onKeyEvent);
    return () => document.removeEventListener(type, onKeyEvent);
  }, [type, enabled]);
}
