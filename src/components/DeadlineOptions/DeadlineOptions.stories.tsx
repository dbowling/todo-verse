import type { Meta, StoryObj } from '@storybook/react-vite';
import { addDays } from 'date-fns';
import { fn } from 'storybook/test';
import { DeadlineOptions } from './DeadlineOptions';

const meta: Meta<typeof DeadlineOptions> = {
  title: 'Components/DeadlineOptions',
  component: DeadlineOptions,
  tags: ['autodocs'],
  args: {
    value: null,
    setDeadline: fn()
  }
};

export default meta;

type Story = StoryObj<typeof DeadlineOptions>;

export const Default: Story = {};

export const WithDeadlineSet: Story = {
  args: {
    value: addDays(new Date(), 10)
  }
};

// MOBILE_SPEC.md §5.7/§7 (batch d): full-width rows and a wider calendar when rendered inside a `Sheet`.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
