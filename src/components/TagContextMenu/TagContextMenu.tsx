import { useRef, useState } from 'react';
import type { MouseEvent, PointerEvent, ReactNode } from 'react';
import { flip, offset, shift, useDismiss, useFloating, useInteractions } from '@floating-ui/react';
import type { Tag } from '../../models/types';
import { useFlag } from '../../flags/useFlag';
import { useThings } from '../../state/hooks';
import { ResponsivePopover } from '../ResponsivePopover';

// AF5 (AREAS_AND_OKRS.md §3.5): a tag's context menu, **Make Area** on a plain tag and **Stop Using as Area** on
// an area (`setTagIsArea`). It wraps a tag chip (the tag field's chips, the tags filter's chips): right-click
// opens it at the pointer on desktop, and a touch long-press (500 ms, under 8 px of movement, MOBILE_SPEC §5)
// opens it as a Sheet on compact (`ResponsivePopover`). The long press that opened it swallows the click that
// would follow, and a right-click does not reach the chip's own mousedown handler, so neither also selects the
// tag. While `area.focus` is off this renders its children as they were: no wrapper, and the browser's own
// context menu is left alone.
//
// The wrapper is `display: contents`, so it takes no part in the chip row's layout.

const LONG_PRESS_MS = 500;
const LONG_PRESS_TOLERANCE_PX = 8;

export interface TagContextMenuProps {
  tag: Tag;
  children: ReactNode;
}

export function TagContextMenu({ tag, children }: TagContextMenuProps) {
  const flagOn = useFlag('area.focus');
  if (!flagOn) {
    return <>{children}</>;
  }
  return <TagContextMenuOn tag={tag}>{children}</TagContextMenuOn>;
}

function TagContextMenuOn({ tag, children }: TagContextMenuProps) {
  const { data, actions } = useThings();
  const live = data.tags.find(candidate => candidate.id === tag.id) ?? tag;
  const [isOpen, setIsOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift({ padding: 8 })]
  });
  const dismiss = useDismiss(context, { outsidePressEvent: 'mousedown' });
  const { getFloatingProps } = useInteractions([dismiss]);

  const timerRef = useRef<number | null>(null);
  const startRef = useRef({ x: 0, y: 0 });
  const longPressedRef = useRef(false);

  function openAt(x: number, y: number) {
    refs.setPositionReference({
      getBoundingClientRect: () => new DOMRect(x, y, 0, 0)
    });
    setIsOpen(true);
  }

  function cancelLongPress() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function handleContextMenu(event: MouseEvent) {
    event.preventDefault();
    openAt(event.clientX, event.clientY);
  }

  function handlePointerDown(event: PointerEvent) {
    longPressedRef.current = false;
    if (event.pointerType !== 'touch') {
      return;
    }
    startRef.current = { x: event.clientX, y: event.clientY };
    cancelLongPress();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      longPressedRef.current = true;
      openAt(startRef.current.x, startRef.current.y);
    }, LONG_PRESS_MS);
  }

  function handlePointerMove(event: PointerEvent) {
    if (timerRef.current === null) {
      return;
    }
    const moved = Math.hypot(
      event.clientX - startRef.current.x,
      event.clientY - startRef.current.y
    );
    if (moved > LONG_PRESS_TOLERANCE_PX) {
      cancelLongPress();
    }
  }

  function handleClickCapture(event: MouseEvent) {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function handleMouseDownCapture(event: MouseEvent) {
    // A right-click is for the menu; the chip's own mousedown (select the tag) must not see it.
    if (event.button === 2) {
      event.stopPropagation();
    }
  }

  function choose() {
    setIsOpen(false);
    actions.setTagIsArea(live.id, !live.isArea);
  }

  return (
    <>
      <div
        className="c-tag-menu-anchor"
        onContextMenu={handleContextMenu}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onClickCapture={handleClickCapture}
        onMouseDownCapture={handleMouseDownCapture}
      >
        {children}
      </div>

      <ResponsivePopover
        open={isOpen}
        onOpenChange={setIsOpen}
        anchor={{ refs, floatingStyles, getFloatingProps }}
        title={live.name}
        className="c-dropdown__content"
      >
        <div className="c-dropdown__content-inner">
          <div className="c-options" role="menu" aria-label={`${live.name} tag`}>
            <div
              role="menuitem"
              tabIndex={0}
              className="c-options__item"
              data-testid="tag-menu-toggle-area"
              onClick={choose}
              onKeyDown={event => event.key === 'Enter' && choose()}
            >
              <div className="c-options__text">
                {live.isArea ? 'Stop Using as Area' : 'Make Area'}
              </div>
            </div>
          </div>
        </div>
      </ResponsivePopover>
    </>
  );
}

export default TagContextMenu;
