import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { SidebarNav } from './SidebarNav';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';

function SidebarContainer({ children }: { children: React.ReactNode }) {
  return <div className="l-container__sidebar">{children}</div>;
}

const meta: Meta<typeof SidebarNav> = {
  title: 'Components/SidebarNav',
  component: SidebarNav,
  tags: ['autodocs'],
  args: {
    reorderItems: fn()
  },
  decorators: [
    Story => (
      <SidebarContainer>
        <Story />
      </SidebarContainer>
    )
  ],
  parameters: {
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof SidebarNav>;

export const Default: Story = {};

export const TodaySelected: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  }
};

export const ProjectSelected: Story = {
  parameters: {
    things: {
      initialData: sampleData,
      initialView: { project: sampleData.projects[0].id }
    } satisfies ThingsStoryParameters
  }
};

export const NoProjects: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, projects: [] },
      initialView: 'inbox'
    } satisfies ThingsStoryParameters
  }
};
