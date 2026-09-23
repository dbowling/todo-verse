import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { InboxView } from './InboxView';

const meta: Meta<typeof InboxView> = {
  title: 'Views/InboxView',
  component: InboxView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof InboxView>;

export const Default: Story = {};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: [] },
      initialView: 'inbox'
    } satisfies ThingsStoryParameters
  }
};
