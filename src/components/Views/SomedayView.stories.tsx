import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { SomedayView } from './SomedayView';

const meta: Meta<typeof SomedayView> = {
  title: 'Views/SomedayView',
  component: SomedayView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'someday' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof SomedayView>;

export const Default: Story = {};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: [], projects: [] },
      initialView: 'someday'
    } satisfies ThingsStoryParameters
  }
};
