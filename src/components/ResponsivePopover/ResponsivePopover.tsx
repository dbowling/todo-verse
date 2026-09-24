import type { CSSProperties, HTMLProps, ReactNode } from 'react';
import { FloatingPortal } from '@floating-ui/react';
import clsx from 'clsx';
import { useLayout } from '../../hooks/useLayout';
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

  if (!open) {
    return null;
  }

  if (compact) {
    return (
      <Sheet
        title={title}
        closeTitle={closeTitle}
        close={() => onOpenChange(false)}
        className={className}
        innerRef={anchor.refs.setFloating}
      >
        {children}
      </Sheet>
    );
  }

  return (
    <FloatingPortal>
      <div
        ref={anchor.refs.setFloating}
        style={anchor.floatingStyles}
        className={clsx('c-popover', className)}
        {...anchor.getFloatingProps()}
      >
        {children}
      </div>
    </FloatingPortal>
  );
}

export default ResponsivePopover;
