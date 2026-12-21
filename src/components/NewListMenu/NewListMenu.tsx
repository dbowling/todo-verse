import { useState } from 'react';
import {
  offset,
  flip,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react';
import { Icon } from '../Icon';
import { ResponsivePopover } from '../ResponsivePopover';

// AF4 (AREAS_AND_OKRS.md §3.5): with `area.focus` on, the sidebar's "New Project" action becomes this small
// menu, **New Project** and **New Area**. A popover on regular layouts and a Sheet on compact
// (`ResponsivePopover`), so inside the drawer it is the same menu. The trigger keeps the look of the
// `New Project` action it replaces; `AppContainer` renders the plain action when the flag is off.

export interface NewListMenuProps {
  onNewProject(): void;
  onNewArea(): void;
}

export function NewListMenu({ onNewProject, onNewArea }: NewListMenuProps) {
  const [isOpen, setIsOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'top-start',
    middleware: [offset(4), flip(), shift()]
  });
  const click = useClick(context);
  const dismiss = useDismiss(context, { outsidePressEvent: 'mousedown' });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

  function choose(action: () => void) {
    setIsOpen(false);
    action();
  }

  return (
    <>
      <div
        ref={refs.setReference}
        className="c-sidebar-actions__item"
        title="Create a new list"
        role="button"
        tabIndex={0}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        data-testid="new-list-menu"
        {...getReferenceProps()}
      >
        <Icon name="plus" className="c-sidebar-actions__icon c-sidebar-actions__icon--plus" />

        <div className="c-sidebar-actions__text">New</div>
      </div>

      <ResponsivePopover
        open={isOpen}
        onOpenChange={setIsOpen}
        anchor={{ refs, floatingStyles, getFloatingProps }}
        title="New"
        className="c-dropdown__content"
      >
        <div className="c-dropdown__content-inner">
          <div className="c-options" role="menu" aria-label="New">
            <div
              role="menuitem"
              tabIndex={0}
              className="c-options__item"
              onClick={() => choose(onNewProject)}
              onKeyDown={event => event.key === 'Enter' && choose(onNewProject)}
            >
              <div className="c-options__text">New Project</div>
            </div>

            <div
              role="menuitem"
              tabIndex={0}
              className="c-options__item"
              onClick={() => choose(onNewArea)}
              onKeyDown={event => event.key === 'Enter' && choose(onNewArea)}
            >
              <div className="c-options__text">New Area</div>
            </div>
          </div>
        </div>
      </ResponsivePopover>
    </>
  );
}

export default NewListMenu;
