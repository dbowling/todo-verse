import { useState } from 'react';
import clsx from 'clsx';
import {
  offset,
  flip,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react';
import { useFocus } from '../../focus';
import { areaTags, FOCUS_ALL, type Focus } from '../../models/focus';
import { useFlag } from '../../flags/useFlag';
import { useThings } from '../../state';
import { ResponsivePopover } from '../ResponsivePopover';

// AF3 (AREAS_AND_OKRS.md §3.3, AO5): the Focus control at the top of the sidebar (and so, on compact, at
// the top of the drawer, which renders the same sidebar): "All ▾" or the focused area's name. It opens a
// picker listing All and the areas in sidebar order, the current choice marked and the ⌥0–⌥9 hints shown
// quietly on regular layouts (hidden on compact, where there is no keyboard). The picker is a popover
// on regular layouts and a Sheet on compact (`ResponsivePopover`), like the other pickers.
//
// Rendered only while `area.focus` is on and at least one area exists; otherwise nothing, so the sidebar
// is exactly what it was. Choosing is instant: every list already derives from the loaded store.

/** ⌥1–⌥9 only exist for the first nine areas. */
const MAX_SHORTCUT_AREAS = 9;

export function FocusControl() {
  const flagOn = useFlag('area.focus');
  const { data } = useThings();
  const { focus, setFocus } = useFocus();
  const [isOpen, setIsOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift()]
  });
  const click = useClick(context);
  const dismiss = useDismiss(context, { outsidePressEvent: 'mousedown' });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

  const areas = areaTags(data);
  if (!flagOn || areas.length === 0) {
    return null;
  }

  const current = focus === FOCUS_ALL ? undefined : areas.find(area => area.id === focus);
  const label = current ? current.name || 'Untitled area' : 'All';

  function choose(next: Focus) {
    setFocus(next);
    setIsOpen(false);
  }

  return (
    <div className="c-sidebar-nav__section c-focus-control">
      <button
        type="button"
        ref={refs.setReference}
        className={clsx('c-sidebar-nav__item', 'c-focus-control__trigger', {
          'is-focused': !!current
        })}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        title="Focus"
        data-testid="focus-control"
        {...getReferenceProps()}
      >
        <div className="c-sidebar-nav__text c-focus-control__label">{label}</div>

        <span className="c-focus-control__caret" aria-hidden="true">
          ▾
        </span>
      </button>

      <ResponsivePopover
        open={isOpen}
        onOpenChange={setIsOpen}
        anchor={{ refs, floatingStyles, getFloatingProps }}
        title="Focus"
        className="c-dropdown__content"
      >
        <div className="c-dropdown__content-inner">
          <div className="c-options" role="listbox" aria-label="Focus">
            <FocusOption
              label="All"
              hint="⌥0"
              selected={focus === FOCUS_ALL}
              onChoose={() => choose(FOCUS_ALL)}
            />

            {areas.map((area, index) => (
              <FocusOption
                key={area.id}
                label={area.name || 'Untitled area'}
                hint={index < MAX_SHORTCUT_AREAS ? `⌥${index + 1}` : undefined}
                selected={focus === area.id}
                onChoose={() => choose(area.id)}
              />
            ))}
          </div>
        </div>
      </ResponsivePopover>
    </div>
  );
}

interface FocusOptionProps {
  label: string;
  hint?: string;
  selected: boolean;
  onChoose(): void;
}

function FocusOption({ label, hint, selected, onChoose }: FocusOptionProps) {
  return (
    <div
      role="option"
      aria-selected={selected}
      className={clsx('c-options__item', { 'is-active': selected })}
      onClick={onChoose}
    >
      <div className="c-options__check" aria-hidden="true">
        {selected ? '✓' : ''}
      </div>

      <div className="c-options__text">{label}</div>

      {hint && <kbd className="c-options__hint">{hint}</kbd>}
    </div>
  );
}

export default FocusControl;
