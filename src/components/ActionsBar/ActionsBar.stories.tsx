import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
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
