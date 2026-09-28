import { useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import clsx from 'clsx';
import { m } from 'motion/react';
import {
  FloatingPortal,
  flip,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useTransitionStyles
} from '@floating-ui/react';
import { useLayout } from '../../hooks/useLayout';
import { slideUp } from '../../motion';
import { Icon } from '../Icon';
import { ResponsivePopover } from '../ResponsivePopover';

// Ports `../app/templates/components/actions-bar.hbs` (template-only component).
//
// `attach-tooltip` (`ember-attacher`, `hideOn="mouseleave click"` `showDelay="700"`) becomes a small
// local `useTooltip()` hook built on `@floating-ui/react`'s `useHover`/`useFocus`/`useDismiss`, reusing
// the existing `c-tooltip` CSS class — the same "popovers/dropdowns -> floating-ui, reuse `c-*` classes"
// approach `TaskForm`/`ProjectCheckbox` use for their dropdowns. The tooltip's reference element is the
// action `<div>` itself (no extra wrapper), matching the `.hbs`, where `{{#attach-tooltip}}` is nested
// directly inside `.c-actions-bar__action` and attaches to that same element.
// `basic-dropdown` (the "more" menu) becomes `useClick`/`useDismiss`, exactly like those components'
// dropdowns.
//
// Track M (M2): the caller (`AppContainer`) wraps `{isActionsBarShown && <ActionsBar/>}` in
// `AnimatePresence` and owns the mount/unmount; this component just needs an animatable element for the
// `slideUp` enter/exit to replace the ported `ember-animated` slide-up transition. `.c-actions-bar`
// centers itself with a CSS `transform: translateX(-50%)` on regular layouts, which would fight
// `slideUp`'s own `y` transform, so the root stays a plain positioning `div` and a `.c-actions-bar__inner`
// wrapper (carrying the bar's visual styling, moved here from `.c-actions-bar` in `actions-bar.css`) is
// the `m.div` that actually animates.

function useTooltip() {
  const [isOpen, setIsOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'top',
    middleware: [offset(8), flip(), shift()]
  });

  // MOBILE_SPEC.md §5.5: tooltips never open from touch.
  const hover = useHover(context, { delay: { open: 700, close: 0 }, mouseOnly: true });
  const focus = useFocus(context);
  const dismiss = useDismiss(context);
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss]);
  const { isMounted, styles: transitionStyles } = useTransitionStyles(context, { duration: 150 });

  return {
    refs,
    floatingStyles,
    transitionStyles,
    isMounted,
    getReferenceProps,
    getFloatingProps,
    close: () => setIsOpen(false)
  };
}

interface ActionButtonProps {
  className?: string;
  onClick?: (event: ReactMouseEvent<Element, MouseEvent>) => void;
  tooltip: ReactNode;
  children: ReactNode;
}

function ActionButton({ className, onClick, tooltip, children }: ActionButtonProps) {
  const {
    refs,
    floatingStyles,
    transitionStyles,
    isMounted,
    getReferenceProps,
    getFloatingProps,
    close
  } = useTooltip();

  return (
    <div
      ref={refs.setReference}
      className={className}
      {...getReferenceProps({
        onClick: event => {
          close();
          onClick?.(event);
        }
      })}
    >
      {children}

      {isMounted && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={{ ...floatingStyles, ...transitionStyles }}
            className="c-tooltip"
            {...getFloatingProps()}
          >
            {tooltip}
          </div>
        </FloatingPortal>
      )}
    </div>
  );
}

export interface ActionsBarProps {
  isInTrashList?: boolean;
  /** MOBILE_SPEC.md §5.2/§6: shown as "N selected" in the compact toolbar (selection mode's only
   * entry point — regular layouts keep cmd/shift-click and don't need a count). Omitted on regular. */
  selectedCount?: number;
  /** `undefined`/`null` renders the "Move" action disabled, mirroring `(if @openMoveDialog '' 'is-disabled')`. */
  openMoveDialog?: (() => void) | null;
  openWhenDialog(): void;
  /** Omitted hides the "Set Deadline" dropdown item, mirroring `{{#if @openDeadlineDialog}}`. */
  openDeadlineDialog?(): void;
  /** Omitted hides the "Set Tags" dropdown item, mirroring `{{#if @openTagsDialog}}`. */
  openTagsDialog?(): void;
  /** Omitted hides the "Mark as Incomplete" dropdown item, mirroring `{{#if @markAsNew}}`. */
  markAsNew?(): void;
  /** Omitted hides the "Mark as Completed" dropdown item, mirroring `{{#if @markAsCompleted}}`. */
  markAsCompleted?(): void;
  markAsCanceled(): void;
  /** E1: "Commit" in the "more" menu (`item.commitments` on); omitted hides it. */
  commit?(): void;
  /** E1: "Uncommit" replaces "Commit" when every selected item is already committed. */
  uncommit?(): void;
  delete(): void;
  undelete(): void;
}

export function ActionsBar({
  isInTrashList,
  selectedCount,
  openMoveDialog,
  openWhenDialog,
  openDeadlineDialog,
  openTagsDialog,
  markAsNew,
  markAsCompleted,
  markAsCanceled,
  commit,
  uncommit,
  delete: deleteItems,
  undelete
}: ActionsBarProps) {
  const { compact } = useLayout();
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  const moreFloating = useFloating({
    open: isMoreOpen,
    onOpenChange: setIsMoreOpen,
    placement: 'top',
    middleware: [offset(4), flip(), shift()]
  });
  const moreInteractions = useInteractions([
    useClick(moreFloating.context),
    useDismiss(moreFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  return (
    <div className="c-actions-bar">
      <m.div
        className="c-actions-bar__inner js-items-actions"
        variants={slideUp}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        {compact && typeof selectedCount === 'number' && (
          <div className="c-actions-bar__count">{selectedCount} selected</div>
        )}

        <ActionButton
          className={clsx('c-actions-bar__action', !openMoveDialog && 'is-disabled')}
          onClick={() => openMoveDialog?.()}
          tooltip={
            <>
              Move selected items
              <br />
              to another list
            </>
          }
        >
          <Icon name="move" className="c-actions-bar__icon" />
          <div className="c-actions-bar__text">Move</div>
        </ActionButton>

        <ActionButton
          className="c-actions-bar__action"
          onClick={openWhenDialog}
          tooltip={
            <>
              Decide when to start
              <br />
              Today or Later?
            </>
          }
        >
          <Icon name="upcoming" className="c-actions-bar__icon" />
          <div className="c-actions-bar__text">When</div>
        </ActionButton>

        {isInTrashList ? (
          <ActionButton
            className="c-actions-bar__action"
            onClick={undelete}
            tooltip="Recover selected items"
          >
            <Icon name="redo" className="c-actions-bar__icon" />
            <div className="c-actions-bar__text">Put back</div>
          </ActionButton>
        ) : (
          <ActionButton
            className="c-actions-bar__action"
            onClick={deleteItems}
            tooltip="Delete selected items"
          >
            <Icon name="delete2" className="c-actions-bar__icon c-actions-bar__icon--delete" />
            <div className="c-actions-bar__text">Delete</div>
          </ActionButton>
        )}

        <div className="c-dropdown">
          <div
            className="c-dropdown__trigger c-actions-bar__action"
            ref={moreFloating.refs.setReference}
            {...moreInteractions.getReferenceProps()}
          >
            <Icon name="more" className="c-dropdown__trigger-icon c-actions-bar__icon" />
          </div>

          <ResponsivePopover
            open={isMoreOpen}
            onOpenChange={setIsMoreOpen}
            anchor={{
              refs: moreFloating.refs,
              floatingStyles: moreFloating.floatingStyles,
              getFloatingProps: moreInteractions.getFloatingProps
            }}
            title="More"
            // On regular, `ResponsivePopover` wraps this in a `.c-popover` (fixed 300px width, its own
            // box-shadow/radius) — neutralized for this bar in `actions-bar.css` so the dropdown keeps
            // looking exactly as it did before, sized by `.c-dropdown__content-inner` as always. `.c-dropdown__content`
            // supplies the transparent background and dropdown z-index, unchanged.
            className="c-dropdown__content c-actions-bar__dropdown-content js-items-actions"
          >
            <div className="c-dropdown__content-inner">
              <div className="c-dropdown__section">
                {openTagsDialog && (
                  <div
                    className="c-dropdown__item c-actions-bar__dropdown-item"
                    onClick={() => {
                      setIsMoreOpen(false);
                      openTagsDialog();
                    }}
                  >
                    <Icon name="tag" className="c-dropdown__item-icon" />
                    <div className="c-dropdown__item-text">Set Tags</div>
                  </div>
                )}

                {openDeadlineDialog && (
                  <div
                    className="c-dropdown__item c-actions-bar__dropdown-item"
                    onClick={() => {
                      setIsMoreOpen(false);
                      openDeadlineDialog();
                    }}
                  >
                    <Icon name="flag" className="c-dropdown__item-icon" />
                    <div className="c-dropdown__item-text">Set Deadline</div>
                  </div>
                )}

                {markAsNew && (
                  <div
                    className="c-dropdown__item c-actions-bar__dropdown-item"
                    onClick={() => {
                      setIsMoreOpen(false);
                      markAsNew();
                    }}
                  >
                    <Icon name="mark-as-uncompleted" className="c-dropdown__item-icon" />
                    <div className="c-dropdown__item-text">Mark as Incomplete</div>
                  </div>
                )}

                {markAsCompleted && (
                  <div
                    className="c-dropdown__item c-actions-bar__dropdown-item"
                    onClick={() => {
                      setIsMoreOpen(false);
                      markAsCompleted();
                    }}
                  >
                    <Icon name="mark-as-completed" className="c-dropdown__item-icon" />
                    <div className="c-dropdown__item-text">Mark as Completed</div>
                  </div>
                )}

                {(uncommit ?? commit) && (
                  <div
                    className="c-dropdown__item c-actions-bar__dropdown-item"
                    onClick={() => {
                      setIsMoreOpen(false);
                      (uncommit ?? commit)?.();
                    }}
                  >
                    <Icon name="flag" className="c-dropdown__item-icon" />
                    <div className="c-dropdown__item-text">{uncommit ? 'Uncommit' : 'Commit'}</div>
                  </div>
                )}

                <div
                  className="c-dropdown__item c-actions-bar__dropdown-item"
                  onClick={() => {
                    setIsMoreOpen(false);
                    markAsCanceled();
                  }}
                >
                  <Icon name="mark-as-canceled" className="c-dropdown__item-icon" />
                  <div className="c-dropdown__item-text">Mark as Canceled</div>
                </div>
              </div>
            </div>
          </ResponsivePopover>
        </div>
      </m.div>
    </div>
  );
}

export default ActionsBar;
