import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { LogbookView } from './LogbookView';

const meta: Meta<typeof LogbookView> = {
  title: 'Views/LogbookView',
  component: LogbookView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'logbook' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof LogbookView>;

export const Default: Story = {};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: [], projects: [] },
      initialView: 'logbook'
    } satisfies ThingsStoryParameters
  }
};
