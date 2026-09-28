import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';

// FEATURE_FLAGS.md §4/§5: the slot exists only while at least one alternative-view flag is on.

const meta: Meta<typeof ViewSwitcherSlot> = {
  title: 'Flags/ViewSwitcherSlot',
  component: ViewSwitcherSlot,
  tags: ['autodocs']
};

export default meta;

type Story = StoryObj<typeof ViewSwitcherSlot>;

export const FlagOn: Story = {
  parameters: { flags: { 'view.kanban': true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('view-switcher-slot')).toBeInTheDocument();
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'view.kanban': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByTestId('view-switcher-slot')).not.toBeInTheDocument();
  }
};

export const FlagOnMobile: Story = {
  ...FlagOn,
  globals: { viewport: { value: 'iphone16' } }
};

export const FlagOffMobile: Story = {
  ...FlagOff,
  globals: { viewport: { value: 'iphone16' } }
};
