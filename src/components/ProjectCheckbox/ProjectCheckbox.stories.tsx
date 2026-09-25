import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import { ProjectCheckbox } from './ProjectCheckbox';
import { projects, tasks } from '../../fixtures/sampleData';
import { tap } from '../../test/touch';
import type { Project } from '../../models/types';

const activeProject = projects.find(project => project.id === 'prjwebsite00000') as Project;
const somedayProject = projects.find(project => project.id === 'prjjapantrip000') as Project;
const completedProject = projects.find(project => project.id === 'prjnewsletter00') as Project;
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

// MOBILE_SPEC.md §5.7/§7 (batch d): the "mark as completed" confirmation moves to a `Sheet` on compact —
// two full-width, `--touch-target` buttons.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  args: { project: activeProject },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);

    const checkbox = canvasElement.querySelector<HTMLElement>('.js-checkbox');
    if (!checkbox) {
      throw new Error('Could not find the checkbox');
    }
    tap(checkbox);

    const dialog = await body.findByRole('dialog');
    const view = canvasElement.ownerDocument.defaultView!;
    // The sheet slides up from `translateY(100%)` (Sheet.tsx's `sheetSlide` variant); wait for that
    // entrance to settle before measuring, rather than assuming it's already applied.
    await waitFor(() =>
      expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0)
    );
    expect(await body.findByText('Mark as Completed')).toBeInTheDocument();
    expect(await body.findByText('Mark as Cancelled')).toBeInTheDocument();
  }
};
