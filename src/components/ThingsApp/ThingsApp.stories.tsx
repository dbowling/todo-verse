import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData, sampleProject } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ThingsApp } from './ThingsApp';

const meta: Meta<typeof ThingsApp> = {
  title: 'App/ThingsApp',
  component: ThingsApp,
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ThingsApp>;

export const Inbox: Story = {};

export const Today: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  }
};

export const Upcoming: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'upcoming' } satisfies ThingsStoryParameters
  }
};

export const Anytime: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'anytime' } satisfies ThingsStoryParameters
  }
};

export const Someday: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'someday' } satisfies ThingsStoryParameters
  }
};

export const Logbook: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'logbook' } satisfies ThingsStoryParameters
  }
};

export const Trash: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'trash' } satisfies ThingsStoryParameters
  }
};

export const Project: Story = {
  parameters: {
    things: {
      initialData: sampleData,
      initialView: { project: sampleProject.id }
    } satisfies ThingsStoryParameters
  }
};
