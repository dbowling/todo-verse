import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { TrashView } from './TrashView';

const meta: Meta<typeof TrashView> = {
  title: 'Views/TrashView',
  component: TrashView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'trash' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof TrashView>;

export const Default: Story = {};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: [], projects: [] },
      initialView: 'trash'
    } satisfies ThingsStoryParameters
  }
};
