import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { ViewSwitcherSlot } from './ViewSwitcherSlot';

// FEATURE_FLAGS.md §4/§5: the slot exists only while at least one alternative-view flag is on.
// VIEWS_SPEC.md §1.6 (K1): once it exists, it's a real List/Board switcher.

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
    expect(canvas.getByRole('radiogroup', { name: 'View' })).toBeInTheDocument();
    expect(canvas.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true');
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'view.kanban': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByTestId('view-switcher-slot')).not.toBeInTheDocument();
  }
};

// Clicking Board (or arrow keys) moves the checked option -- the switch itself; whether it changes what
// the view renders is each view's own story (e.g. `TodayView.stories.tsx`).
export const ToggleChangesChecked: Story = {
  parameters: { flags: { 'view.kanban': true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const boardOption = canvas.getByRole('radio', { name: 'Board' });

    await userEvent.click(boardOption);
    await expect(boardOption).toHaveAttribute('aria-checked', 'true');
    await expect(canvas.getByRole('radio', { name: 'List' })).toHaveAttribute(
      'aria-checked',
      'false'
    );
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
