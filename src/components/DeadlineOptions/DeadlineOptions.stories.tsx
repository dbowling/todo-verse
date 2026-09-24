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
