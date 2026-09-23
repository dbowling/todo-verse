import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AnytimeView } from './AnytimeView';

const meta: Meta<typeof AnytimeView> = {
  title: 'Views/AnytimeView',
  component: AnytimeView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'anytime' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof AnytimeView>;

export const Default: Story = {};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: [], projects: [] },
      initialView: 'anytime'
    } satisfies ThingsStoryParameters
  }
};
