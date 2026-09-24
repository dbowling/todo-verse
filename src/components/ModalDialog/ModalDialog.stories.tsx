import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { ModalDialog } from './ModalDialog';

const meta: Meta<typeof ModalDialog> = {
  title: 'Components/ModalDialog',
  component: ModalDialog,
  tags: ['autodocs'],
  args: {
    title: 'Delete project?',
    close: fn(),
    children: 'This will move the project and its to-dos to Trash.'
  }
};

export default meta;

type Story = StoryObj<typeof ModalDialog>;

export const Default: Story = {};

export const CustomCloseTitle: Story = {
  args: {
    title: 'New tag',
    closeTitle: 'Done',
    children: 'Tag form goes here.'
  }
};

export const LongBody: Story = {
  args: {
    title: 'Keyboard shortcuts',
    children: (
      <div>
        {Array.from({ length: 8 }, (_, index) => (
          <p key={index}>Line {index + 1} of scrollable modal content.</p>
        ))}
      </div>
    )
  }
};
