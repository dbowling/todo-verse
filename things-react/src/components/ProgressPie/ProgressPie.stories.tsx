import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProgressPie } from './ProgressPie';

const meta: Meta<typeof ProgressPie> = {
  title: 'Components/ProgressPie',
  component: ProgressPie,
  tags: ['autodocs'],
  args: {
    progress: 40
  },
  decorators: [
    Story => (
      <div style={{ width: 24, height: 24, color: '#2560bd' }}>
        <Story />
      </div>
    )
  ]
};

export default meta;

type Story = StoryObj<typeof ProgressPie>;

export const Default: Story = {};

export const Zero: Story = {
  args: { progress: 0 }
};

export const HalfComplete: Story = {
  args: { progress: 50 }
};

export const Complete: Story = {
  args: { progress: 100 }
};

export const DashedBorder: Story = {
  args: { progress: 25, isDashedBorder: true }
};
