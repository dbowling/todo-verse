import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { TodayView } from './TodayView';

const meta: Meta<typeof TodayView> = {
  title: 'Views/TodayView',
  component: TodayView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof TodayView>;

export const Default: Story = {};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: [], projects: [] },
      initialView: 'today'
    } satisfies ThingsStoryParameters
  }
};
