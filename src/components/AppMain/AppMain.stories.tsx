import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData, sampleProject } from '../../fixtures/sampleData';
import { sortByOrder } from '../../models/order';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AppMain } from './AppMain';
import { ItemsList } from '../ItemsList';

const inboxItems = sortByOrder(sampleData.tasks.filter(task => task.isInbox));

const meta: Meta<typeof AppMain> = {
  title: 'Components/AppMain',
  component: AppMain,
  tags: ['autodocs'],
  decorators: [
    Story => (
      <div className="l-container__main">
        <Story />
      </div>
    )
  ],
  parameters: {
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof AppMain>;

export const Default: Story = {
  args: {
    folder: 'inbox',
    hasContent: true,
    children: selectBetween => <ItemsList items={inboxItems} selectBetween={selectBetween} />
  }
};

export const Empty: Story = {
  args: {
    folder: 'inbox',
    hasContent: false,
    children: () => null
  }
};

export const ProjectHeader: Story = {
  args: {
    folder: 'project',
    project: sampleProject,
    hasContent: true,
    children: selectBetween => (
      <ItemsList
        items={sampleData.tasks.filter(task => task.projectId === sampleProject.id)}
        selectBetween={selectBetween}
      />
    )
  }
};

// MOBILE_SPEC.md §4: compact folder padding (16px horizontal, 12px top, plus safe areas).
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  args: {
    folder: 'inbox',
    hasContent: true,
    children: selectBetween => <ItemsList items={inboxItems} selectBetween={selectBetween} />
  }
};
