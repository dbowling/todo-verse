import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, within } from 'storybook/test';
import { EraseWarningDialog } from './EraseWarningDialog';

// No Ember original — new for Toverse's B6.3 (SYNC_DESIGN.md §13/D8).

const meta: Meta<typeof EraseWarningDialog> = {
  title: 'Sync/EraseWarningDialog',
  component: EraseWarningDialog,
  tags: ['autodocs'],
  args: {
    outboxCount: 2,
    quarantineCount: 1,
    onExport: fn(),
    onCancel: fn(),
    onErase: fn()
  }
};

export default meta;

type Story = StoryObj<typeof EraseWarningDialog>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/2 unsent changes and 1 failed change/)).toBeInTheDocument();
  }
};

export const OnlyUnsent: Story = {
  args: { outboxCount: 3, quarantineCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/3 unsent changes/)).toBeInTheDocument();
    expect(canvas.queryByText(/failed change/)).not.toBeInTheDocument();
  }
};

export const OnlyFailed: Story = {
  args: { outboxCount: 0, quarantineCount: 1 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/1 failed change/)).toBeInTheDocument();
    expect(canvas.queryByText(/unsent change/)).not.toBeInTheDocument();
  }
};

export const ExportCallsAction: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await fireEvent.click(canvas.getByText('Export JSON'));
    expect(args.onExport).toHaveBeenCalled();
  }
};

export const CancelCallsAction: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await fireEvent.click(canvas.getByText('Cancel'));
    expect(args.onCancel).toHaveBeenCalled();
  }
};

export const EraseCallsAction: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await fireEvent.click(canvas.getByText('Erase anyway'));
    expect(args.onErase).toHaveBeenCalled();
  }
};

// MOBILE_SPEC.md §6 / CONVERSION_SPEC.md: mobile variant.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
