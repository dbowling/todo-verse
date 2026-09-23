import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AppContainer } from './AppContainer';
import { ViewOutlet } from '../Views';

const meta: Meta<typeof AppContainer> = {
  title: 'Components/AppContainer',
  component: AppContainer,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof AppContainer>;

export const Default: Story = {
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

export const TodayView: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};
