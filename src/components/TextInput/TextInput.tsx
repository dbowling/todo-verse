import { useLayoutEffect, useRef } from 'react';
import type { InputHTMLAttributes, KeyboardEvent } from 'react';

// Ported from `../app/components/text-input.js` (tagName: 'input' + `ember-autoresize`'s
// `shouldResizeWidth`). A hidden sizer <span> mirrors the input's computed font styles and its
// measured width drives the input's `width`, the same trick `ember-autoresize` uses.

export interface TextInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'className' | 'placeholder'
> {
  value: string;
  placeholder?: string;
  className?: string;
  /** Grow/shrink the input's width to fit its content. Defaults to `true`. */
  autoresize?: boolean;
  /** `update=(action ...)` — fired on every `input`/`change`. */
  update?: (value: string) => void;
  /** `enter=(action ...)` — fired on `keyup` when the key is Enter. */
  enter?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** `escape-press=(action ...)` — fired on `keyup` when the key is Escape. */
  escapePress?: (event: KeyboardEvent<HTMLInputElement>) => void;
}

export function TextInput({
  value,
  placeholder,
  className,
  autoresize = true,
  update,
  enter,
  escapePress,
  onKeyUp,
  ...rest
}: TextInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const sizerRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const inputEl = inputRef.current;
    const sizerEl = sizerRef.current;
    if (!autoresize || !inputEl || !sizerEl) {
      return;
    }

    const computed = window.getComputedStyle(inputEl);
    sizerEl.style.font = computed.font;
    sizerEl.style.letterSpacing = computed.letterSpacing;
    sizerEl.style.padding = computed.padding;
    sizerEl.style.border = computed.border;
    sizerEl.textContent = value || placeholder || '.';

    inputEl.style.width = `${sizerEl.offsetWidth}px`;
  }, [autoresize, value, placeholder, className]);

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (event.target.value !== value) {
      update?.(event.target.value);
    }
  }

  function handleKeyUp(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      enter?.(event);
    } else if (event.key === 'Escape') {
      escapePress?.(event);
    }

    onKeyUp?.(event);
  }

  return (
    <>
      <input
        {...rest}
        ref={inputRef}
        type="text"
        className={className}
        value={value}
        placeholder={placeholder}
        onChange={handleChange}
        onKeyUp={handleKeyUp}
      />
      {autoresize && (
        <span
          ref={sizerRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            visibility: 'hidden',
            whiteSpace: 'pre',
            top: -9999,
            left: -9999
          }}
        />
      )}
    </>
  );
}

export default TextInput;
