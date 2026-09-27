import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { GuardedView } from './GuardedView';

// FEATURE_FLAGS.md §4/§5: FlagOn/FlagOff (plus mobile) for the view guard point. `List`/`Alt` are fake
// components standing in for a real view/Kanban board (K1 hasn't shipped one yet) — the point under test is
// which one renders, not what either looks like.
function List() {
  return <p data-testid="list-content">List form</p>;
}
function Alt() {
  return <p data-testid="alt-content">Board form</p>;
}

const meta: Meta<typeof GuardedView> = {
  title: 'Flags/GuardedView',
  component: GuardedView,
  tags: ['autodocs'],
  args: { flag: 'view.kanban', List, Alt }
};

export default meta;

type Story = StoryObj<typeof GuardedView>;

export const FlagOn: Story = {
  parameters: { flags: { 'view.kanban': true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('alt-content')).toBeInTheDocument();
    expect(canvas.queryByTestId('list-content')).not.toBeInTheDocument();
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'view.kanban': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('list-content')).toBeInTheDocument();
    expect(canvas.queryByTestId('alt-content')).not.toBeInTheDocument();
  }
};

// K1 hasn't shipped a real `Alt` yet — every real view registry entry looks like this today. Flipping the
// flag on changes nothing until one exists, which is the whole point of the fallback.
export const FlagOnWithNoAltYet: Story = {
  args: { Alt: undefined },
  parameters: { flags: { 'view.kanban': true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('list-content')).toBeInTheDocument();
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
