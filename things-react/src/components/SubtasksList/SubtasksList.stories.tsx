import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import type { Subtask } from '../../models/types';
import { sampleTaskWithSubtasks } from '../../fixtures/sampleData';
import { SubtasksList } from './SubtasksList';

const sampleItems: Subtask[] = sampleTaskWithSubtasks.subtasks;

const meta: Meta<typeof SubtasksList> = {
  title: 'Components/SubtasksList',
  component: SubtasksList,
  tags: ['autodocs'],
  args: {
    items: sampleItems,
    reorderItems: fn()
  }
};

export default meta;

type Story = StoryObj<typeof SubtasksList>;

export const Default: Story = {};

export const Empty: Story = {
  args: {
    items: []
  }
};

export const AllCompleted: Story = {
  args: {
    items: sampleItems.map(item => ({ ...item, isCompleted: true }))
  }
};

export const Interactive: Story = {
  render: function InteractiveSubtasksList() {
    const [items, setItems] = useState<Subtask[]>(sampleItems);
    return <SubtasksList items={items} reorderItems={setItems} />;
  }
};
