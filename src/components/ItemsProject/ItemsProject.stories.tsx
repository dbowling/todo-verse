import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement, ReactNode } from 'react';
import { useEffect } from 'react';
import { fn } from 'storybook/test';
import type { Project } from '../../models/types';
import { projects, sampleData, tasks } from '../../fixtures/sampleData';
import { useItemSelector } from '../../state';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ItemsProject } from './ItemsProject';

const activeProject = projects.find(
  project => project.id === 'project-website-redesign'
) as Project;
const somedayProject = projects.find(project => project.id === 'project-japan-trip') as Project;
const completedProject = projects.find(
  project => project.id === 'project-newsletter-relaunch'
) as Project;
const canceledProject: Project = {
  ...completedProject,
  id: 'project-canceled-demo',
  status: 'canceled'
};
const noProgressProject: Project = {
  ...activeProject,
  id: 'project-empty-demo',
  name: '',
  deadline: null,
  tagIds: []
};

// `ItemsProject` no longer calls `useSortable` itself — that now lives on `ItemsList`'s `SortableItem`
// wrapper — so no `DndContext`/`SortableContext` ancestor is needed here. Still wrapped in a `.c-folder`
// container so it renders with the padding of a real folder/list page.
function FolderContainer({ children }: { items: Project[]; children: ReactNode }) {
  return <div className="c-folder">{children}</div>;
}

function withSelected(projectId: string) {
  return function Decorator(Story: () => ReactElement) {
    function SelectOnMount({ children }: { children: ReactNode }) {
      const itemSelector = useItemSelector();
      useEffect(() => {
        itemSelector.selectOnly(projectId);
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

const meta: Meta<typeof ItemsProject> = {
  title: 'Components/ItemsProject',
  component: ItemsProject,
  tags: ['autodocs'],
  args: {
    item: activeProject,
    selectBetween: fn()
  },
  decorators: [
    (Story, context) => (
      <FolderContainer items={[context.args.item as Project]}>
        <Story />
      </FolderContainer>
    )
  ],
  parameters: {
    things: {
      initialData: {
        tasks,
        projects: [
          activeProject,
          somedayProject,
          completedProject,
          canceledProject,
          noProgressProject
        ],
        tags: sampleData.tags
      }
    } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ItemsProject>;

export const Default: Story = {
  args: { item: activeProject }
};

export const Someday: Story = {
  args: { item: somedayProject }
};

export const Completed: Story = {
  args: { item: completedProject }
};

export const Canceled: Story = {
  args: { item: canceledProject }
};

export const Selected: Story = {
  decorators: [withSelected(activeProject.id)]
};

export const EmptyNoTasksNoDeadline: Story = {
  args: { item: noProgressProject }
};
