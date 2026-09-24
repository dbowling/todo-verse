import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData, sampleProject } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ProjectView } from './ProjectView';

const meta: Meta<typeof ProjectView> = {
  title: 'Views/ProjectView',
  component: ProjectView,
  tags: ['autodocs'],
  args: {
    projectId: sampleProject.id
  },
  parameters: {
    things: {
      initialData: sampleData,
      initialView: { project: sampleProject.id }
    } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ProjectView>;

export const Default: Story = {};
