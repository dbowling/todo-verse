import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement, ReactNode } from 'react';
import { useEffect } from 'react';
import { fn } from 'storybook/test';
import type { Task } from '../../models/types';
import {
  sampleCompletedTask,
  sampleData,
  sampleOverdueTask,
  sampleTask,
  sampleTaskWithSubtasks,
  tasks
} from '../../fixtures/sampleData';
import { useTaskEditor } from '../../state';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { TaskForm } from './TaskForm';

// `TaskForm` edits the shared `useTaskEditor()` draft rather than receiving a `task` prop, so every
// story needs the draft loaded before it renders. This wrapper calls `edit(task)` on mount (and waits
// for the draft to show up) — see `CONVERSION_SPEC.md`'s note on TaskForm stories.
function LoadDraft({ task, children }: { task: Task; children: ReactNode }) {
  const taskEditor = useTaskEditor();

  useEffect(() => {
    taskEditor.edit(task);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  if (!taskEditor.isEditing(task.id)) {
    return null;
  }

  return <>{children}</>;
}

function withTaskDraft(task: Task) {
  return function Decorator(Story: () => ReactElement) {
    return (
      <LoadDraft task={task}>
        <Story />
      </LoadDraft>
    );
  };
}

const taskInProject: Task = tasks.find(task => task.id === 'task-wireframes')!;

const taskWithEverything: Task = {
  ...sampleOverdueTask,
  notes: 'Call the accountant first, then upload the scanned receipts.',
  subtasks: [
    { id: 'story-sub-1', name: 'Scan receipts', isCompleted: true },
    { id: 'story-sub-2', name: 'Fill out the form', isCompleted: false }
  ]
};

const meta: Meta<typeof TaskForm> = {
  title: 'Components/TaskForm',
  component: TaskForm,
  tags: ['autodocs'],
  args: {
    placeholder: 'New To-Do',
    stopEditing: fn()
  },
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof TaskForm>;

export const Default: Story = {
  decorators: [withTaskDraft(sampleTaskWithSubtasks)]
};

export const WithNotesSubtasksTagsAndDeadline: Story = {
  decorators: [withTaskDraft(taskWithEverything)]
};

export const Inbox: Story = {
  decorators: [withTaskDraft(sampleTask)]
};

export const InProject: Story = {
  decorators: [withTaskDraft(taskInProject)]
};

export const Completed: Story = {
  decorators: [withTaskDraft(sampleCompletedTask)]
};
