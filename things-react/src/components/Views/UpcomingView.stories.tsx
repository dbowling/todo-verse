import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { UpcomingView } from './UpcomingView';

const meta: Meta<typeof UpcomingView> = {
  title: 'Views/UpcomingView',
  component: UpcomingView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'upcoming' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof UpcomingView>;

export const Default: Story = {};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: [], projects: [] },
      initialView: 'upcoming'
    } satisfies ThingsStoryParameters
  }
};
