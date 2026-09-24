import { addDays, subDays } from 'date-fns';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DeadlineInfo } from './DeadlineInfo';

const meta: Meta<typeof DeadlineInfo> = {
  title: 'Components/DeadlineInfo',
  component: DeadlineInfo,
  tags: ['autodocs'],
  args: {
    className: 'c-item__deadline',
    deadline: addDays(new Date(), 5)
  }
};

export default meta;

type Story = StoryObj<typeof DeadlineInfo>;

export const Default: Story = {};

export const DueToday: Story = {
  args: { deadline: new Date() }
};

export const DueSoon: Story = {
  args: { deadline: addDays(new Date(), 1) }
};

export const FarInFuture: Story = {
  args: { deadline: addDays(new Date(), 30) }
};

export const Overdue: Story = {
  args: { deadline: subDays(new Date(), 4) }
};
