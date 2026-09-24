import { useState } from 'react';
import {
  FloatingPortal,
  offset,
  flip,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react';
import { trashItems } from '../../models/selectors';
import { useThings } from '../../state';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';

// Ports `../app/templates/trash.hbs` + `../app/controllers/trash.js`.
//
// `attach-popover` (`ember-attacher`, `showOn="click" hideOn="clickout escapekey"`) becomes
// `@floating-ui/react`'s `useClick`/`useDismiss`, reusing the existing `c-popover` CSS class — the same
// approach `ProjectForm`'s "mark as completed" popover uses.
export function TrashView() {
  const { data, actions } = useThings();
  const items = trashItems(data);

  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const { refs, floatingStyles, context } = useFloating({
    open: isPopoverOpen,
    onOpenChange: setIsPopoverOpen,
    placement: 'bottom',
    middleware: [offset(4), flip(), shift()]
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context, { outsidePressEvent: 'mousedown' })
  ]);

  const sorted = [...items].sort(
    (a, b) => (b.deletedAt?.getTime() ?? 0) - (a.deletedAt?.getTime() ?? 0)
  );

  return (
    <AppMain folder="trash" hasContent={items.length > 0}>
      {selectBetween => (
        <>
          <div className="c-folder__buttons">
            <button
              className="c-folder__button c-folder__button--action"
              ref={refs.setReference}
              {...getReferenceProps()}
            >
              Empty Trash
            </button>

            {isPopoverOpen && (
              <FloatingPortal>
                <div
                  ref={refs.setFloating}
                  style={floatingStyles}
                  className="c-popover"
                  {...getFloatingProps()}
                >
                  <div className="c-popover__inner">
                    <div className="c-popover__title">
                      Are you sure you want to remove the items in the Trash permanently?
                    </div>

                    <div
                      className="c-popover__option c-popover__option--danger"
                      onClick={() => {
                        setIsPopoverOpen(false);
                        actions.destroyDeletedItems();
                      }}
                    >
                      Empty Trash
                    </div>
                  </div>
                </div>
              </FloatingPortal>
            )}
          </div>

          <ItemsList items={sorted} isSortable={false} selectBetween={selectBetween} />
        </>
      )}
    </AppMain>
  );
}

export default TrashView;
