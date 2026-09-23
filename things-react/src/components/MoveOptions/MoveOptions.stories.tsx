import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { projects, tags, tasks } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { MoveOptions } from './MoveOptions';

const meta: Meta<typeof MoveOptions> = {
  title: 'Components/MoveOptions',
  component: MoveOptions,
  tags: ['autodocs'],
  args: {
    moveToInbox: fn(),
    moveToProject: fn()
  },
  parameters: {
    things: { initialData: { tasks, projects, tags } } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof MoveOptions>;

export const Default: Story = {};

export const NoActiveProjects: Story = {
  parameters: {
    things: { initialData: { tasks: [], projects: [], tags: [] } } satisfies ThingsStoryParameters
  }
};
