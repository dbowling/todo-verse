import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { tap } from '../../test/touch';
import { ActionsBar } from './ActionsBar';

const meta: Meta<typeof ActionsBar> = {
  title: 'Components/ActionsBar',
  component: ActionsBar,
  tags: ['autodocs'],
  args: {
    isInTrashList: false,
    openMoveDialog: fn(),
    openWhenDialog: fn(),
    openDeadlineDialog: fn(),
    openTagsDialog: fn(),
    markAsNew: fn(),
    markAsCompleted: fn(),
    markAsCanceled: fn(),
    delete: fn(),
    undelete: fn()
  },
  decorators: [
    Story => (
      <div className="c-folder" style={{ position: 'relative', minHeight: 160 }}>
        <Story />
      </div>
    )
  ]
};

export default meta;

type Story = StoryObj<typeof ActionsBar>;

export const Default: Story = {};

export const MoveDisabled: Story = {
  args: { openMoveDialog: undefined }
};

export const InTrashList: Story = {
  args: { isInTrashList: true }
};

export const MinimalDropdown: Story = {
  args: {
    openTagsDialog: undefined,
    openDeadlineDialog: undefined,
    markAsNew: undefined,
    markAsCompleted: undefined
  }
};

// MOBILE_SPEC.md §4: compact full-width bottom toolbar with a selection count and, §5.7, the "more"
// menu opening as a `Sheet` (a `role="dialog"` at the bottom) instead of an anchored popover.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  args: { selectedCount: 2 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    expect(canvas.getByText('2 selected')).toBeInTheDocument();

    const moreTrigger = canvasElement.querySelector('.c-dropdown__trigger') as HTMLElement;
    tap(moreTrigger);

    const sheet = await body.findByRole('dialog');
    expect(sheet).toBeInTheDocument();
    expect(body.getByText('Mark as Canceled')).toBeInTheDocument();
  }
};

// Desktop regression: the "more" menu keeps opening as an anchored popover, not a sheet.
export const MoreMenuDesktop: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    const moreTrigger = canvasElement.querySelector('.c-dropdown__trigger') as HTMLElement;
    moreTrigger.click();

    expect(await body.findByText('Mark as Canceled')).toBeInTheDocument();
    expect(body.queryByRole('dialog')).not.toBeInTheDocument();
    expect(canvas.queryByText('2 selected')).not.toBeInTheDocument();
  }
};
