import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { Item } from '../../models/types';
import { projects, sampleData, tasks } from '../../fixtures/sampleData';
import { sortByOrder } from '../../models/order';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ItemsList } from './ItemsList';

const mixedItems: Item[] = sortByOrder([
  projects.find(project => project.id === 'project-website-redesign')!,
  tasks.find(task => task.id === 'task-standup')!,
  tasks.find(task => task.id === 'task-tax-documents')!,
  tasks.find(task => task.id === 'task-plan-weekend-trip')!
]);

const logbookItems: Item[] = [
  tasks.find(task => task.id === 'task-completed-groceries')!,
  tasks.find(task => task.id === 'task-canceled-gym')!
];

const meta: Meta<typeof ItemsList> = {
  title: 'Components/ItemsList',
  component: ItemsList,
  tags: ['autodocs'],
  args: {
    items: mixedItems,
    selectBetween: fn()
  },
  decorators: [
    Story => (
      <div className="c-folder">
        <Story />
      </div>
    )
  ],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ItemsList>;

export const Default: Story = {};

export const Empty: Story = {
  args: { items: [] }
};

export const ReadOnlyLogbook: Story = {
  args: { items: logbookItems, isSortable: false }
};
