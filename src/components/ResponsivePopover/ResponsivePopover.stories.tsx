import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  offset,
  flip,
  shift,
  useFloating,
  useInteractions,
  useClick,
  useDismiss
} from '@floating-ui/react';
import { expect, within } from 'storybook/test';
import { ResponsivePopover } from './ResponsivePopover';

// Demo trigger, mirroring the shape real call sites (ProjectCheckbox, TaskForm, ...) already use: a
// `useFloating()` + `useInteractions()` pair, with the reference half wired to the trigger element and
// the floating half handed to `ResponsivePopover` via `anchor`.
function Demo() {
  const [open, setOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: 'bottom',
    middleware: [offset(8), flip(), shift()]
  });

  const click = useClick(context);
  const dismiss = useDismiss(context);
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

  return (
    <div style={{ padding: 60 }}>
      <button ref={refs.setReference} {...getReferenceProps()}>
        Open When menu
      </button>

      <ResponsivePopover
        open={open}
        onOpenChange={setOpen}
        anchor={{ refs, floatingStyles, getFloatingProps }}
        title="When"
      >
        <div className="c-popover__inner">
          <div className="c-popover__option">Today</div>
          <div className="c-popover__option">This Evening</div>
          <div className="c-popover__option">Someday</div>
        </div>
      </ResponsivePopover>
    </div>
  );
}

const meta: Meta<typeof Demo> = {
  title: 'Components/ResponsivePopover',
  component: Demo,
  tags: ['autodocs']
};

export default meta;

type Story = StoryObj<typeof Demo>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = await canvas.findByText('Open When menu');
    trigger.click();

    const body = within(canvasElement.ownerDocument.body);
    expect(await body.findByText('Today')).toBeInTheDocument();
    expect(body.queryByRole('dialog')).not.toBeInTheDocument();
  }
};

// MOBILE_SPEC.md §5.7: every `useFloating` menu/popover moves to `ResponsivePopover`, which renders as
// an anchored floating-ui popover on regular and a `Sheet` on compact.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = await canvas.findByText('Open When menu');
    trigger.click();

    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(await body.findByText('Today')).toBeInTheDocument();
  }
};
