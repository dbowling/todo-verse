import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement, ReactNode } from 'react';
import { useEffect } from 'react';
import { fn } from 'storybook/test';
import type { Task } from '../../models/types';
import {
  sampleCanceledTask,
  sampleCompletedTask,
  sampleData,
  sampleOverdueTask,
  sampleTask
} from '../../fixtures/sampleData';
import { useItemSelector, useTaskEditor } from '../../state';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ItemsTask } from './ItemsTask';

// `ItemsTask` no longer calls `useSortable` itself — that now lives on `ItemsList`'s `SortableItem`
// wrapper — so no `DndContext`/`SortableContext` ancestor is needed here. Still wrapped in a `.c-folder`
// container so it renders with the padding of a real folder/list page.
function FolderContainer({ children }: { items: Task[]; children: ReactNode }) {
  return <div className="c-folder">{children}</div>;
}

function withSelected(taskId: string) {
  return function Decorator(Story: () => ReactElement) {
    function SelectOnMount({ children }: { children: ReactNode }) {
      const itemSelector = useItemSelector();
      useEffect(() => {
        itemSelector.selectOnly(taskId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return <>{children}</>;
    }

    return (
      <SelectOnMount>
        <Story />
      </SelectOnMount>
    );
  };
}

function withEditing(task: Task) {
  return function Decorator(Story: () => ReactElement) {
    function EditOnMount({ children }: { children: ReactNode }) {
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

    return (
      <EditOnMount>
        <Story />
      </EditOnMount>
    );
  };
}

const meta: Meta<typeof ItemsTask> = {
  title: 'Components/ItemsTask',
  component: ItemsTask,
  tags: ['autodocs'],
  args: {
    task: sampleTask,
    selectBetween: fn()
  },
  decorators: [
    (Story, context) => (
      <FolderContainer items={[context.args.task as Task]}>
        <Story />
      </FolderContainer>
    )
  ],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ItemsTask>;

export const Default: Story = {};

export const Completed: Story = {
  args: { task: sampleCompletedTask }
};

export const Canceled: Story = {
  args: { task: sampleCanceledTask }
};

export const Selected: Story = {
  decorators: [withSelected(sampleTask.id)]
};

export const Editing: Story = {
  decorators: [withEditing(sampleTask)]
};

export const WithDeadlineTagsAndNotes: Story = {
  args: { task: sampleOverdueTask }
};
