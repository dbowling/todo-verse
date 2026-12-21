import { useState, type KeyboardEvent } from 'react';
import { TextInput } from '../TextInput';

// AF4 (AREAS_AND_OKRS.md §3.5): the body of the "New Area" dialog -- it asks for a name. Rendered inside
// `ModalDialog`/`Sheet` via `useModal().openModal` like `ConfirmPrompt`, so it owns only the field and the two
// buttons. Enter confirms and Escape cancels; an empty (or blank) name cancels instead of creating nothing.
// Confirmation listens to `keydown`, not `keyup`: the dialog opens from a menu item activated with Enter,
// whose `keyup` would otherwise land in the new field and close it again at once.

export interface NewAreaPromptProps {
  onCreate(name: string): void;
  onCancel(): void;
}

export function NewAreaPrompt({ onCreate, onCancel }: NewAreaPromptProps) {
  const [name, setName] = useState('');

  function submit() {
    const trimmed = name.trim();
    if (trimmed === '') {
      onCancel();
      return;
    }
    onCreate(trimmed);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  }

  return (
    <div className="c-new-area">
      <TextInput
        className="c-new-area__input"
        value={name}
        placeholder="Area name"
        aria-label="Area name"
        autoresize={false}
        autoFocus
        update={setName}
        onKeyDown={handleKeyDown}
      />

      <div className="c-confirm__actions">
        <button type="button" className="c-confirm__button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="c-confirm__button c-confirm__button--primary"
          onClick={submit}
        >
          Create
        </button>
      </div>
    </div>
  );
}

export default NewAreaPrompt;
