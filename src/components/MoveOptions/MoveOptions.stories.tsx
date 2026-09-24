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

// MOBILE_SPEC.md §5.7/§7 (batch d): full-width, `--touch-target` rows when rendered inside a `Sheet`.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
