import type { Meta, StoryObj } from '@storybook/react-vite';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { fn } from 'storybook/test';
import type { Subtask } from '../../models/types';
import { SubtasksItem } from './SubtasksItem';

const sampleItem: Subtask = { id: 'sub-1', name: 'Pack the tent', isCompleted: false };
const emptyItem: Subtask = { id: 'sub-empty', name: '', isCompleted: false };

const meta: Meta<typeof SubtasksItem> = {
  title: 'Components/SubtasksItem',
  component: SubtasksItem,
  tags: ['autodocs'],
  args: {
    item: sampleItem,
    isEditing: false,
    toggleItem: fn(),
    edit: fn(),
    clearEditor: fn(),
    createItemUnder: fn(),
    deleteItem: fn(),
    editItemAbove: fn(),
    renameItem: fn()
  },
  decorators: [
    Story => (
      // `useSortable` (`@dnd-kit/sortable`) needs a `DndContext`/`SortableContext` ancestor, normally
      // provided by `SubtasksList` — wrap standalone stories with one so drag state resolves.
      <DndContext>
        <SortableContext items={[sampleItem.id, emptyItem.id]}>
          <Story />
        </SortableContext>
      </DndContext>
    )
  ]
};

export default meta;

type Story = StoryObj<typeof SubtasksItem>;

export const Default: Story = {};

export const Completed: Story = {
  args: {
    item: { ...sampleItem, isCompleted: true }
  }
};

export const Editing: Story = {
  args: {
    isEditing: true
  }
};

export const Empty: Story = {
  args: {
    item: emptyItem,
    isEditing: true
  }
};
