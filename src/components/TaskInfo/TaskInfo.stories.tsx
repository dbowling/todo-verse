import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { TaskInfo } from './TaskInfo';
import { projects, tags, tasks } from '../../fixtures/sampleData';
import type { Task } from '../../models/types';

const todayTaskWithDeadline = tasks.find(task => task.id === 'task-tax-documents') as Task;
const taskWithSubtasksAndNotes = tasks.find(task => task.id === 'task-plan-weekend-trip') as Task;
const projectTask = tasks.find(task => task.id === 'task-wireframes') as Task;
const upcomingProjectTask = tasks.find(task => task.id === 'task-hosting-quote') as Task;
const completedTask = tasks.find(task => task.id === 'task-completed-groceries') as Task;
const canceledTask = tasks.find(task => task.id === 'task-canceled-gym') as Task;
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
