import { useEffect, useState } from 'react';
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
import { areaTags } from '../../models/focus';
import type { Task } from '../../models/types';
import { useItemSelector, useThings } from '../../state';
import { ItemsList } from '../ItemsList';
import { ResponsivePopover } from '../ResponsivePopover';
import { sortByOrder } from '../Views/viewHelpers';

// AF6 (AREAS_AND_OKRS.md §3.4, AO21): the hint at the bottom of a focused Inbox. Strict Focus (AO6) hides Inbox
// to-dos that have no area (captured with Focus on All, or on another device), so a quiet line says how many
// there are. Choosing it shows them below as ordinary task rows; **Assign area** (next to the line, enabled
// while at least one of them is selected) opens an area picker, the focused area first then the others in
// sidebar order, and adds the chosen area tag to each selected to-do, one update per to-do. Assigned to-dos
// leave the hint (and join the list above when the focused area was chosen). Choosing the line again hides
// them. `InboxView` renders this only with Focus on an area and only when `items` is not empty, so with Focus
// on All, or nothing untagged, the Inbox is exactly what it was.

export interface InboxAreaHintProps {
  /** The active Inbox to-dos with no area at all (`areaIdsOf` empty). */
  items: Task[];
  /** The focused area's id. */
  focusedAreaId: string;
  selectBetween?(element: HTMLElement): void;
}

export function InboxAreaHint({ items, focusedAreaId, selectBetween }: InboxAreaHintProps) {
  const { data, actions } = useThings();
  const itemSelector = useItemSelector();
  const [isRevealed, setIsRevealed] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    open: isPickerOpen,
    onOpenChange: setIsPickerOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift()]
  });
  const click = useClick(context);
  const dismiss = useDismiss(context, { outsidePressEvent: 'mousedown' });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

  const hasItems = items.length > 0;
  useEffect(() => {
    if (!hasItems) {
      setIsRevealed(false);
      setIsPickerOpen(false);
    }
  }, [hasItems]);

  if (!hasItems) {
    return null;
  }

  const selectedIds = items.filter(item => itemSelector.isSelected(item.id)).map(item => item.id);
  const canAssign = isRevealed && selectedIds.length > 0;
  const areas = areaTags(data);
  const ordered = [
    ...areas.filter(area => area.id === focusedAreaId),
    ...areas.filter(area => area.id !== focusedAreaId)
  ];

  function assign(areaId: string) {
    setIsPickerOpen(false);
    for (const id of selectedIds) {
      actions.addItemTag(id, areaId);
    }
    itemSelector.clear();
  }

  return (
    <div className="c-area-hint" data-testid="inbox-area-hint">
      <div className="c-area-hint__line">
        <button
          type="button"
          className="c-area-hint__toggle"
          aria-expanded={isRevealed}
          onClick={() => {
            setIsRevealed(revealed => !revealed);
            setIsPickerOpen(false);
          }}
        >
          {items.length === 1
            ? '1 to-do without an area'
            : `${items.length} to-dos without an area`}
        </button>

        {isRevealed && (
          <button
            type="button"
            ref={refs.setReference}
            className={clsx('c-area-hint__assign', { 'is-disabled': !canAssign })}
            disabled={!canAssign}
            aria-haspopup="listbox"
            aria-expanded={isPickerOpen}
            {...getReferenceProps()}
          >
            Assign area
          </button>
        )}
      </div>

      {isRevealed && (
        <div className="c-area-hint__items" data-testid="inbox-area-hint-items">
          <ItemsList items={sortByOrder(items)} selectBetween={selectBetween} />
        </div>
      )}

      <ResponsivePopover
        open={isPickerOpen}
        onOpenChange={setIsPickerOpen}
        anchor={{ refs, floatingStyles, getFloatingProps }}
        title="Assign area"
        // `js-items-actions`: the picker is portaled outside the list, and `AppMain` clears the selection on a
        // mousedown outside itself unless it lands on an items action (as the actions bar's pickers do).
        className="c-dropdown__content js-items-actions"
      >
        <div className="c-dropdown__content-inner">
          <div className="c-options" role="listbox" aria-label="Assign area">
            {ordered.map(area => (
              <div
                key={area.id}
                role="option"
                aria-selected={false}
                tabIndex={0}
                className="c-options__item"
                onClick={() => assign(area.id)}
                onKeyDown={event => event.key === 'Enter' && assign(area.id)}
              >
                <div className="c-options__text">{area.name || 'Untitled area'}</div>
              </div>
            ))}
          </div>
        </div>
      </ResponsivePopover>
    </div>
  );
}

export default InboxAreaHint;
