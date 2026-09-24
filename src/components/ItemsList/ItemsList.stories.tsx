import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { Item } from '../../models/types';
import { projects, sampleData, tasks } from '../../fixtures/sampleData';
import { sortByOrder } from '../../models/order';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ItemsList } from './ItemsList';

const mixedItems: Item[] = sortByOrder([
  projects.find(project => project.id === 'prjwebsite00000')!,
  tasks.find(task => task.id === 'tskstandup00000')!,
  tasks.find(task => task.id === 'tsktaxdocs00000')!,
  tasks.find(task => task.id === 'tskweekendcamp0')!
]);

const logbookItems: Item[] = [
  tasks.find(task => task.id === 'tskcompleted000')!,
  tasks.find(task => task.id === 'tskcanceled0000')!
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
