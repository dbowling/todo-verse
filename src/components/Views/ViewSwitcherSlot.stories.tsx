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

// E2 (VIEWS_SPEC.md §2.6, EM9): with `view.eisenhower` on, the slot holds the List / Matrix control on the
// five lists that have it (Today here) -- and stays an inert marker on any other view.
export const MatrixFlagOn: Story = {
  parameters: {
    flags: { 'view.kanban': false, 'view.eisenhower': true },
    things: { initialView: 'today' }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvas.getByRole('radiogroup', { name: 'Show as' });
    expect(within(group).getByRole('radio', { name: 'List' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Matrix' })).not.toBeChecked();
  }
};

export const MatrixFlagOnOtherView: Story = {
  parameters: {
    flags: { 'view.kanban': false, 'view.eisenhower': true },
    things: { initialView: 'logbook' }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('view-switcher-slot')).toBeInTheDocument();
    expect(canvas.queryByRole('radiogroup')).not.toBeInTheDocument();
  }
};

export const MatrixFlagOff: Story = {
  parameters: {
    flags: { 'view.kanban': false, 'view.eisenhower': false },
    things: { initialView: 'today' }
  },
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
