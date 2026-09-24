import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { AppHeader } from './AppHeader';

const meta: Meta<typeof AppHeader> = {
  title: 'Components/AppHeader',
  component: AppHeader,
  tags: ['autodocs'],
  args: {
    title: 'today',
    onMenuClick: fn()
  }
};

export default meta;

type Story = StoryObj<typeof AppHeader>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByRole('button', { name: 'Menu' })).toBeInTheDocument();
    expect(await canvas.findByText('today')).toBeInTheDocument();
  }
};

export const WithRightSlot: Story = {
  args: {
    rightSlot: <button>Select</button>
  }
};

// The new components each get a Default and a Compact story (`MOBILE_SPEC.md` §6).
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
