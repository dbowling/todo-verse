import type { CSSProperties, HTMLProps, ReactNode } from 'react';
import { FloatingPortal } from '@floating-ui/react';
import { AnimatePresence, m } from 'motion/react';
import { useLayout } from '../../hooks/useLayout';
import { pop } from '../../motion';
import { Sheet } from '../Sheet';

// New in batch a (`MOBILE_SPEC.md` §3, "Shared building blocks" and §5.7, "Popovers -> sheets on
// compact"). One API over both presentations: the anchored floating-ui popover on regular layouts, a
// `Sheet` on compact.
//
// `anchor` is the *floating* half of a `useFloating()` + `useInteractions()` call the caller already
// makes to position its trigger element (see e.g. `ProjectCheckbox.tsx`, `TaskForm.tsx`): the caller
// keeps `refs.setReference`/`getReferenceProps()` on its own trigger element, and hands the rest here.
//
// Usage (regular call sites already have this shape — only the JSX wrapping changes):
//
//   const { refs, floatingStyles, context } = useFloating({ open, onOpenChange: setOpen, ... });
//   const { getReferenceProps, getFloatingProps } = useInteractions([...]);
//
//   <div ref={refs.setReference} {...getReferenceProps()}>trigger</div>
//   <ResponsivePopover
//     open={open}
//     onOpenChange={setOpen}
//     anchor={{ refs, floatingStyles, getFloatingProps }}
//     title="When"
//   >
//     <WhenOptions ... />
//   </ResponsivePopover>

export interface ResponsivePopoverAnchor {
  refs: { setFloating: (node: HTMLElement | null) => void };
  floatingStyles: CSSProperties;
  getFloatingProps: (userProps?: HTMLProps<HTMLElement>) => Record<string, unknown>;
}

export interface ResponsivePopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: ResponsivePopoverAnchor;
  title?: ReactNode;
  closeTitle?: string;
  children?: ReactNode;
  className?: string;
}

export function ResponsivePopover({
  open,
  onOpenChange,
  anchor,
  title,
  closeTitle,
  children,
  className
}: ResponsivePopoverProps) {
  const { compact } = useLayout();

  return (
    <AnimatePresence>
      {open &&
        (compact ? (
          <Sheet
            title={title}
            closeTitle={closeTitle}
            close={() => onOpenChange(false)}
            innerRef={anchor.refs.setFloating}
          >
            {children}
          </Sheet>
        ) : (
          <FloatingPortal>
            {/* The outer element is a plain `div`: floating-ui owns its position/`transform` via
                `anchor.refs.setFloating`/`floatingStyles`, and `useDismiss` tracks it, so it must not be
                an animated `m.div`. The inner `m.div` gets the `pop` exit animation and carries the
                classes instead (see the comment on `className` below), so it doesn't fight floating-ui's
                own transform. floating-ui's `transform` makes the outer element the stacking context, so
                it carries the z-index `.c-dropdown__content` used to give it. */}
            <div
              ref={anchor.refs.setFloating}
              style={{ ...anchor.floatingStyles, zIndex: 'var(--z-index-fs-dialog)' }}
              {...anchor.getFloatingProps()}
            >
              <m.div
                // Regular-layout call sites give an explicit `className` when they need to reuse an
                // existing dropdown/menu look verbatim (e.g. TaskForm's `c-dropdown__content`) so the DOM
                // stays identical to the pre-ResponsivePopover markup; call sites that already used the
                // plain popover look (e.g. ProjectCheckbox, TrashView) omit it and fall back to
                // `c-popover`, same as before this component existed.
                className={className ?? 'c-popover'}
                variants={pop}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                {children}
              </m.div>
            </div>
          </FloatingPortal>
        ))}
    </AnimatePresence>
  );
}

export default ResponsivePopover;
