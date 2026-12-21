import clsx from 'clsx';
import { autoUpdate, FloatingPortal, flip, offset, size, useFloating } from '@floating-ui/react';
import {
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent
} from 'react';
import type { Tag } from '../../models/types';
import { useThings } from '../../state/hooks';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { useKeyboard } from '../../hooks/useKeyboard';
import { AreaGlyph } from '../AreaGlyph';
import { Icon } from '../Icon';
import { TagContextMenu } from '../TagContextMenu';

// Ports `../app/components/tags-field.js` + `../app/templates/components/tags-field.hbs`.
//
// `ember-basic-dropdown` is replaced with `@floating-ui/react` (the dropdown is always "open" in the
// Ember source — `initiallyOpened=true` with an `onClose` that always returns `false` — its visibility
// is really driven by `areOptionsShown`, so there is no interactive open/close state to port).
//
// `ember-keyboard`'s document-level `keyDown('Backspace')` / `keyDown('ArrowLeft')` / etc. bindings,
// gated by `keyboardActivated: notEmpty('selectedTag')`, are ported with `useKeyboard` (also
// document-level), enabled only while a tag is selected — this intentionally fires regardless of
// which element currently has DOM focus, exactly like the Ember original.

function getNextItem<T>(list: T[], item: T | null): T | null {
  if (item === null) {
    return null;
  }
  const index = list.indexOf(item);
  if (index === -1) {
    return null;
  }
  return list[index + 1] ?? null;
}

function getPreviousItem<T>(list: T[], item: T | null): T | null {
  if (item === null) {
    return null;
  }
  const index = list.indexOf(item);
  if (index === -1) {
    return null;
  }
  return list[index - 1] ?? null;
}

function isCaretAtStart(input: HTMLInputElement): boolean {
  return input.selectionStart === 0 && input.selectionEnd === 0;
}

export interface TagsFieldProps {
  itemTags: Tag[];
  addTag(tag: Tag): void;
  removeTag(tag: Tag): void;
  /** Synchronously creates (and returns) a new tag record. */
  createTag(name: string): Tag;
}

export function TagsField({ itemTags, addTag, removeTag, createTag }: TagsFieldProps) {
  const { data } = useThings();

  const [rawInput, setRawInput] = useState('');
  const [isDropdownOn, setIsDropdownOn] = useState(false);
  const [selectedTag, setSelectedTag] = useState<Tag | null>(null);
  const [activeTagOption, setActiveTagOption] = useState<Tag | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  const normalizedInput = rawInput.trim();
  const areOptionsShown = isDropdownOn && normalizedInput.length > 0;

  function computeTagOptions(normalized: string): Tag[] {
    if (!normalized) {
      return [];
    }
    return data.tags.filter(tag => tag.name.startsWith(normalized) && !itemTags.includes(tag));
  }

  const tagOptions = computeTagOptions(normalizedInput);

  // MOBILE_SPEC.md §5.3: the autocomplete stays anchored to the input on every layout (it's attached to
  // a focused field with the on-screen keyboard up), but needs `flip()` and `size()` so it repositions
  // and shrinks to fit above the keyboard. `size()`'s `availableHeight` already accounts for
  // `window.visualViewport` on WebKit (see `@floating-ui/dom`'s `getViewportRect`), which is what
  // shrinks when the iOS keyboard opens.
  const { refs, floatingStyles } = useFloating({
    open: areOptionsShown,
    placement: 'bottom-start',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip({ padding: 8 }),
      size({
        padding: 8,
        apply({ rects, elements, availableHeight }) {
          elements.floating.style.minWidth = `${rects.reference.width}px`;
          elements.floating.style.maxHeight = `${Math.max(availableHeight, 120)}px`;
          elements.floating.style.overflowY = 'auto';
        }
      })
    ]
  });

  const outsideClickRef = useOutsideClick<HTMLDivElement>(event => {
    const target = event.target as HTMLElement;
    if (target.closest('.js-dropdown')) {
      return;
    }
    deactivateComponent();
  });

  function setRootRef(node: HTMLDivElement | null) {
    outsideClickRef.current = node;
    refs.setReference(node);
  }

  // Global, `selectedTag`-gated bindings (`onBackspace`/`onArrowLeft`/`onArrowRight`/`onTab`/
  // `onShiftTab`/`onEnter` in the Ember source).
  useKeyboard(
    {
      Backspace: event => {
        event.preventDefault();
        if (!selectedTag) {
          return;
        }
        const tagToRemove = selectedTag;
        const isLastTag = tagToRemove === itemTags[itemTags.length - 1];
        if (isLastTag) {
          focusInput();
          moveInputCaretToStart();
        } else {
          selectTagInternal(getNextItem(itemTags, tagToRemove));
        }
        removeTag(tagToRemove);
      },
      ArrowLeft: () => {
        selectTagInternal(getPreviousItem(itemTags, selectedTag));
      },
      ArrowRight: event => {
        const nextTag = getNextItem(itemTags, selectedTag);
        if (nextTag) {
          selectTagInternal(nextTag);
        } else {
          event.preventDefault();
          focusInput();
          moveInputCaretToStart();
        }
      },
      Tab: () => deactivateComponent(),
      'shift+Tab': () => deactivateComponent(),
      Enter: () => clearTagSelection()
    },
    { enabled: selectedTag !== null }
  );

  function deactivateComponent() {
    setIsDropdownOn(false);
    setSelectedTag(null);
  }

  function clearTagSelection() {
    setSelectedTag(null);
  }

  function focusInput() {
    inputRef.current?.focus();
  }

  function blurInput() {
    inputRef.current?.blur();
  }

  function clearInput() {
    setRawInput('');
  }

  function moveInputCaretToStart() {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    input.selectionStart = 0;
    input.selectionEnd = 0;
  }

  function selectTagInternal(tag: Tag | null) {
    if (!tag) {
      return;
    }
    setSelectedTag(tag);
    setIsDropdownOn(false);
    blurInput();
  }

  function createAndAddTag() {
    if (!normalizedInput) {
      return;
    }
    const newTagName = normalizedInput;
    const suitableOption = tagOptions.find(tag => tag.name === newTagName);
    if (suitableOption) {
      addTag(suitableOption);
      return;
    }
    const isUniqueName = !data.tags.some(tag => tag.name === newTagName);
    if (isUniqueName) {
      addTag(createTag(newTagName));
    }
  }

  // Public "actions" from the Ember source.

  function handleTagClick(tag: Tag) {
    selectTagInternal(tag);
  }

  function handleAddTagOption(tag: Tag) {
    addTag(tag);
    clearInput();
    focusInput();
  }

  function handleAddNewTag() {
    createAndAddTag();
    clearInput();
    focusInput();
  }

  function handleRemoveTagClick(event: MouseEvent, tag: Tag) {
    event.stopPropagation();
    if (tag === selectedTag) {
      selectTagInternal(getNextItem(itemTags, tag));
    }
    removeTag(tag);
  }

  function handleInputFocus() {
    clearTagSelection();
    setIsDropdownOn(true);
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;
    setRawInput(value);
    const options = computeTagOptions(value.trim());
    setActiveTagOption(options[0] ?? null);
  }

  function handleInputEnter() {
    if (!normalizedInput) {
      clearInput();
      blurInput();
      return;
    }
    if (activeTagOption) {
      addTag(activeTagOption);
    } else {
      createAndAddTag();
    }
    clearInput();
  }

  function handleInputEscape() {
    if (rawInput) {
      clearInput();
    } else {
      blurInput();
    }
  }

  function handleInputKeyUp(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      handleInputEnter();
    } else if (event.key === 'Escape') {
      handleInputEscape();
    }
  }

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    const { key } = event;
    const target = event.currentTarget;

    if (key === 'Tab') {
      deactivateComponent();
      return;
    }

    if ((key === 'ArrowLeft' || key === 'Backspace') && isCaretAtStart(target)) {
      selectTagInternal(itemTags[itemTags.length - 1] ?? null);
      event.stopPropagation();
      return;
    }

    if (key === 'ArrowUp') {
      const newActiveOption = activeTagOption
        ? tagOptions[tagOptions.indexOf(activeTagOption) - 1]
        : tagOptions[tagOptions.length - 1];

      if (newActiveOption) {
        setActiveTagOption(newActiveOption);
      }

      // Preventing default behaviour where browser moves caret to start.
      event.preventDefault();
      return;
    }

    if (key === 'ArrowDown' && activeTagOption) {
      const activeIndex = tagOptions.indexOf(activeTagOption);
      const isLastOption = activeIndex === tagOptions.length - 1;
      const newActiveOption = isLastOption ? null : (tagOptions[activeIndex + 1] ?? null);
      setActiveTagOption(newActiveOption);

      // Preventing default behaviour where browser moves caret to end.
      event.preventDefault();
    }
  }

  return (
    <div className="c-tags-field">
      <div ref={setRootRef} className="c-dropdown">
        {itemTags.map(tag => (
          <TagContextMenu key={tag.id} tag={tag}>
            <div
              className={clsx('c-tags-field__tag', { 'is-selected': tag === selectedTag })}
              onClick={() => handleTagClick(tag)}
              data-test-tags-field-tag={tag.id}
            >
              <div className="c-tags-field__tag-text">
                <AreaGlyph tag={tag} />
                {tag.name}
              </div>

              <div
                className="c-tags-field__remove"
                onClick={event => handleRemoveTagClick(event, tag)}
                data-test-tags-field-remove
              >
                <Icon name="no" />
              </div>
            </div>
          </TagContextMenu>
        ))}

        <input
          ref={inputRef}
          type="text"
          className="c-tags-field__input js-input"
          value={rawInput}
          placeholder="Add Tags"
          onChange={handleInputChange}
          onKeyUp={handleInputKeyUp}
          onKeyDown={handleInputKeyDown}
          onFocus={handleInputFocus}
          data-test-tags-field-input=""
        />

        {areOptionsShown && (
          <FloatingPortal>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              className="c-dropdown__content js-items-actions"
            >
              <div className="c-dropdown__content-inner">
                <div className="c-options c-options--small js-dropdown">
                  <div className="c-options__section">
                    {tagOptions.map(tag => (
                      <div
                        key={tag.id}
                        className={clsx('c-options__item', {
                          'is-active': tag === activeTagOption
                        })}
                        data-test-tags-field-option={tag.id}
                        onClick={() => handleAddTagOption(tag)}
                      >
                        <Icon name="tag" className="c-icon c-options__icon" />

                        <div className="c-options__text">{tag.name}</div>
                      </div>
                    ))}

                    <div
                      className={clsx('c-options__item', { 'is-active': !activeTagOption })}
                      data-test-tags-field-option="create"
                      onClick={handleAddNewTag}
                    >
                      <Icon name="plus" className="c-icon c-options__icon" />

                      <div className="c-options__text">{normalizedInput}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </FloatingPortal>
        )}
      </div>
    </div>
  );
}

export default TagsField;
