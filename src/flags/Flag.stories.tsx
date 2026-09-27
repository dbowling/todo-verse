import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { Flag } from './Flag';

// FEATURE_FLAGS.md §5: every flagged component gets `FlagOn`/`FlagOff` stories (plus mobile variants)
// with play tests, since the headless test run can't click the toolbar - these pin the flag via
// `parameters.flags` instead (see `.storybook/preview.tsx`'s second decorator). The toolbar's per-flag
// Default/On/Off control still works when browsing this story manually.
const meta: Meta<typeof Flag> = {
  title: 'Flags/Flag',
  component: Flag,
  tags: ['autodocs'],
  args: {
    name: 'view.kanban',
    fallback: <p data-testid="fallback">List view (fallback)</p>,
    children: <p data-testid="content">Kanban board</p>
  }
};

export default meta;

type Story = StoryObj<typeof Flag>;

export const FlagOn: Story = {
  parameters: { flags: { 'view.kanban': true } },
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('[data-testid="content"]')).toBeInTheDocument();
    expect(canvasElement.querySelector('[data-testid="fallback"]')).not.toBeInTheDocument();
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'view.kanban': false } },
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('[data-testid="fallback"]')).toBeInTheDocument();
    expect(canvasElement.querySelector('[data-testid="content"]')).not.toBeInTheDocument();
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
