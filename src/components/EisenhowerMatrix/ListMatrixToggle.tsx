import { useRef, type KeyboardEvent } from 'react';
import clsx from 'clsx';
import { Icon, type IconName } from '../Icon';
import { useListMode, type ListMode } from './MatrixModeContext';
import type { MatrixListView } from './matrixItems';

// E2 (VIEWS_SPEC.md §2.6, EM9): the List / Matrix segmented control in a list's title row
// (`ViewSwitcherSlot`). A radiogroup: one radio is a tab stop (roving tabindex), the arrow keys move and
// select. Icon + label on regular layouts, icon-only on compact (`view-switcher.css` hides the label).

const OPTIONS: Array<{ mode: ListMode; label: string; icon: IconName }> = [
  { mode: 'list', label: 'List', icon: 'view-list' },
  { mode: 'matrix', label: 'Matrix', icon: 'view-matrix' }
];

export interface ListMatrixToggleProps {
  view: MatrixListView;
}

export function ListMatrixToggle({ view }: ListMatrixToggleProps) {
  const { mode, setMode } = useListMode(view);
  const optionRefs = useRef<Partial<Record<ListMode, HTMLButtonElement | null>>>({});

  function select(next: ListMode) {
    setMode(next);
    optionRefs.current[next]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const index = OPTIONS.findIndex(option => option.mode === mode);
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      select(OPTIONS[(index + 1) % OPTIONS.length].mode);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      select(OPTIONS[(index - 1 + OPTIONS.length) % OPTIONS.length].mode);
    }
  }

  return (
    <div className="c-view-switcher" role="radiogroup" aria-label="Show as">
      {OPTIONS.map(option => {
        const selected = option.mode === mode;
        return (
          <button
            key={option.mode}
            ref={element => {
              optionRefs.current[option.mode] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.label}
            tabIndex={selected ? 0 : -1}
            className={clsx('c-view-switcher__option', selected && 'is-selected')}
            onClick={() => setMode(option.mode)}
            onKeyDown={handleKeyDown}
          >
            <Icon name={option.icon} className="c-view-switcher__icon" />
            <span className="c-view-switcher__label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default ListMatrixToggle;
