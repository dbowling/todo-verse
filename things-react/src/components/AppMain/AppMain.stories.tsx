import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData, sampleProject } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AppMain } from './AppMain';
import { ItemsList } from '../ItemsList';

const inboxItems = sampleData.tasks.filter(task => task.isInbox).sort((a, b) => a.order - b.order);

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
