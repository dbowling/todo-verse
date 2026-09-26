import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { TaskInfo } from './TaskInfo';
import { projects, tags, tasks } from '../../fixtures/sampleData';
import type { Task } from '../../models/types';

const todayTaskWithDeadline = tasks.find(task => task.id === 'tsktaxdocs00000') as Task;
const taskWithSubtasksAndNotes = tasks.find(task => task.id === 'tskweekendcamp0') as Task;
const projectTask = tasks.find(task => task.id === 'tskwireframes00') as Task;
const upcomingProjectTask = tasks.find(task => task.id === 'tskhostingquote') as Task;
const completedTask = tasks.find(task => task.id === 'tskcompleted000') as Task;
const canceledTask = tasks.find(task => task.id === 'tskcanceled0000') as Task;
const emptyTask: Task = {
  ...todayTaskWithDeadline,
  id: 'task-empty-demo',
  name: '',
  deadline: null,
  tagIds: []
};

const meta: Meta<typeof TaskInfo> = {
  title: 'Components/TaskInfo',
  component: TaskInfo,
  tags: ['autodocs'],
  args: {
    task: todayTaskWithDeadline,
    placeholder: 'New To-Do',
    isProjectShown: true,
    toggleCheckbox: fn()
  },
  parameters: {
    things: {
      initialData: { tasks, projects, tags }
    }
  }
};

export default meta;

type Story = StoryObj<typeof TaskInfo>;

export const Default: Story = {};

export const TodayWithOverdueDeadline: Story = {
  args: { task: todayTaskWithDeadline }
};

export const WithSubtasksAndNotes: Story = {
  args: { task: taskWithSubtasksAndNotes }
};

export const WithProject: Story = {
  args: { task: projectTask, isProjectShown: true }
};

export const UpcomingWithProject: Story = {
  args: { task: upcomingProjectTask, isProjectShown: true }
};

export const Completed: Story = {
  args: { task: completedTask }
};

export const Canceled: Story = {
  args: { task: canceledTask }
};

export const EmptyPlaceholder: Story = {
  args: { task: emptyTask }
};

// UX_IMPROVEMENTS.md M9: `ItemsTask` overrides the checkbox's checked appearance while a completion
// is lingering, before the task's own status has actually changed.
export const PendingComplete: Story = {
  args: { task: todayTaskWithDeadline, checked: true }
};
