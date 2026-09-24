import TextareaAutosize, { type TextareaAutosizeProps } from 'react-textarea-autosize';
import type { KeyboardEvent } from 'react';

// Ported from `../app/components/text-area.js` (tagName: 'textarea' + `ember-autoresize`'s
// `shouldResizeHeight`), replaced with `react-textarea-autosize`.

export interface TextAreaProps extends Omit<
  TextareaAutosizeProps,
  'value' | 'onChange' | 'className' | 'placeholder' | 'maxRows'
> {
  value: string;
  placeholder?: string;
  className?: string;
  /** Kept for API parity with the Ember component; `react-textarea-autosize` always autosizes height. */
  autoresize?: boolean;
  /** `max-rows=10` */
  maxRows?: number;
  /** `update=(action ...)` — fired on every `input`/`change`. */
  update?: (value: string) => void;
  /** `escape-press=(action ...)` — fired on `keyup` when the key is Escape. */
  escapePress?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}

export function TextArea({
  value,
  placeholder,
  className,
  maxRows,
  update,
  escapePress,
  onKeyUp,
  autoresize: _autoresize,
  ...rest
}: TextAreaProps) {
  function handleChange(event: React.ChangeEvent<HTMLTextAreaElement>) {
    if (event.target.value !== value) {
      update?.(event.target.value);
    }
  }

  function handleKeyUp(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') {
      escapePress?.(event);
    }

    onKeyUp?.(event);
  }

  return (
    <TextareaAutosize
      {...rest}
      className={className}
      value={value}
      placeholder={placeholder}
      maxRows={maxRows}
      onChange={handleChange}
      onKeyUp={handleKeyUp}
    />
  );
}

export default TextArea;
