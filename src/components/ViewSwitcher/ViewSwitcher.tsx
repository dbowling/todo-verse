import { useRef, type KeyboardEvent } from 'react';
import clsx from 'clsx';
import { Icon } from '../Icon';
import type { ViewMode } from './ViewModeContext';

export interface ViewSwitcherProps {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
}

const OPTIONS: Array<{ value: ViewMode; label: string; icon: 'view-list' | 'view-board' }> = [
  { value: 'list', label: 'List', icon: 'view-list' },
  { value: 'board', label: 'Board', icon: 'view-board' }
];

const ARROW_KEYS: Record<string, 1 | -1> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1
};

// VIEWS_SPEC.md §1.6 (K1): a two-option segmented control, List/Board (icon plus label; icon only on
// compact, MOBILE_SPEC.md §4). It's a `radiogroup`/`radio` pair rather than tabs -- choosing an option
// changes what's shown in place, it doesn't navigate -- with the native radio-group keyboard pattern:
// arrow keys move both the selection and focus. Epic E's Matrix option (VIEWS_SPEC §1.6) adds a third
// entry to `OPTIONS` later without changing this component's shape.
export function ViewSwitcher({ value, onChange }: ViewSwitcherProps) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const delta = ARROW_KEYS[event.key];
    if (!delta) {
      return;
    }
    event.preventDefault();

    const currentIndex = OPTIONS.findIndex(option => option.value === value);
    const nextIndex = (currentIndex + delta + OPTIONS.length) % OPTIONS.length;
    const next = OPTIONS[nextIndex];
    onChange(next.value);
    buttonRefs.current[nextIndex]?.focus();
  }

  return (
    <div className="c-view-switcher" role="radiogroup" aria-label="View" onKeyDown={handleKeyDown}>
      {OPTIONS.map((option, index) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            ref={element => {
              buttonRefs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.label}
            tabIndex={selected ? 0 : -1}
            className={clsx('c-view-switcher__option', selected && 'is-selected')}
            onClick={() => onChange(option.value)}
          >
            <Icon name={option.icon} className="c-icon c-view-switcher__icon" aria-hidden="true" />
            <span className="c-view-switcher__label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default ViewSwitcher;
