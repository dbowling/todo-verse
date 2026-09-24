import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { ProjectCheckbox } from './ProjectCheckbox';
import { projects, tasks } from '../../fixtures/sampleData';
import type { Project } from '../../models/types';

const activeProject = projects.find(
  project => project.id === 'project-website-redesign'
) as Project;
const somedayProject = projects.find(project => project.id === 'project-japan-trip') as Project;
const completedProject = projects.find(
  project => project.id === 'project-newsletter-relaunch'
) as Project;
const canceledProject: Project = {
  ...completedProject,
  id: 'project-canceled-demo',
  status: 'canceled'
};
const noTasksProject: Project = {
  ...activeProject,
  id: 'project-no-tasks-demo',
  name: 'Empty project'
};
const projectTasks = tasks.filter(task => task.projectId === activeProject.id);

const meta: Meta<typeof ProjectCheckbox> = {
  title: 'Components/ProjectCheckbox',
  component: ProjectCheckbox,
  tags: ['autodocs'],
  args: {
    project: activeProject,
    markProjectAsNew: fn(),
    markProjectAsCompleted: fn()
  },
  parameters: {
    things: {
      initialData: {
        tasks: projectTasks,
        projects: [activeProject, somedayProject, completedProject, noTasksProject],
        tags: []
      }
    }
  }
};

export default meta;

type Story = StoryObj<typeof ProjectCheckbox>;

export const Default: Story = {};

export const WithActiveTasks: Story = {
  args: { project: activeProject }
};

export const NoActiveTasks: Story = {
  args: { project: noTasksProject }
};

export const Someday: Story = {
  args: { project: somedayProject }
};

export const Completed: Story = {
  args: { project: completedProject }
};

export const Canceled: Story = {
  args: { project: canceledProject }
};

export const Big: Story = {
  args: { project: activeProject, isBig: true }
};
