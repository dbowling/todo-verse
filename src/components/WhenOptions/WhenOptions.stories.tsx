import type { Meta, StoryObj } from '@storybook/react-vite';
import { addDays } from 'date-fns';
import { fn } from 'storybook/test';
import { WhenOptions } from './WhenOptions';

const meta: Meta<typeof WhenOptions> = {
  title: 'Components/WhenOptions',
  component: WhenOptions,
  tags: ['autodocs'],
  args: {
    selectedDate: null,
    setWhen: fn()
  }
};

export default meta;

type Story = StoryObj<typeof WhenOptions>;

export const Default: Story = {};

export const WithUpcomingDateSelected: Story = {
  args: {
    selectedDate: addDays(new Date(), 5)
  }
};

// MOBILE_SPEC.md §5.7/§7 (batch d): full-width rows and a wider calendar when rendered inside a `Sheet`.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
