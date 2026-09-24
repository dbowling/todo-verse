import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { Project } from '../../models/types';
import {
  sampleCompletedProject,
  sampleData,
  sampleProject,
  projects
} from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ProjectForm } from './ProjectForm';

const somedayProject: Project = projects.find(project => project.id === 'project-japan-trip')!;

const deletedProject: Project = { ...sampleProject, id: 'project-story-deleted', isDeleted: true };

const emptyProject: Project = {
  ...sampleProject,
  id: 'project-story-empty',
  name: 'Home organization',
  notes: '',
  tagIds: [],
  deadline: null
};

const meta: Meta<typeof ProjectForm> = {
  title: 'Components/ProjectForm',
  component: ProjectForm,
  tags: ['autodocs'],
  args: {
    project: sampleProject,
    setProjectName: fn(),
    setProjectNotes: fn(),
    markProjectAsCompleted: fn(),
    markProjectAsNew: fn(),
    deleteProject: fn(),
    undeleteProject: fn(),
    setProjectWhen: fn(),
    setProjectDeadline: fn(),
    addItemTag: fn(),
    removeItemTag: fn()
  },
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ProjectForm>;

/** `project-website-redesign`: has a deadline, tags, and several active tasks (anytime, with a deadline). */
export const Default: Story = {};

/** `project-japan-trip`: `when: 'someday'`, no deadline — the When row is shown, the deadline row isn't. */
export const Someday: Story = {
  args: {
    project: somedayProject
  }
};

/** `project-newsletter-relaunch`: `status: 'completed'`, no tasks left. */
export const Completed: Story = {
  args: {
    project: sampleCompletedProject
  }
};

/** A project with no tasks at all — "Mark as completed" in the dropdown menu completes it directly,
 * without the "this project has N incomplete to-dos" popover. */
export const NoActiveTasks: Story = {
  args: {
    project: emptyProject
  }
};

/** `isDeleted: true` — the dropdown menu offers "Recover deleted project" instead of "Delete project". */
export const Deleted: Story = {
  args: {
    project: deletedProject
  }
};
