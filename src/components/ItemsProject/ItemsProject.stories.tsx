import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement, ReactNode } from 'react';
import { useEffect } from 'react';
import { expect, fireEvent, fn, waitFor } from 'storybook/test';
import type { Project } from '../../models/types';
import { projects, sampleData, tasks } from '../../fixtures/sampleData';
import { useItemSelector, useThings } from '../../state';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { tap } from '../../test/touch';
import { ItemsProject } from './ItemsProject';

const activeProject = projects.find(project => project.id === 'prjwebsite00000') as Project;
const somedayProject = projects.find(project => project.id === 'prjjapantrip000') as Project;
const completedProject = projects.find(project => project.id === 'prjnewsletter00') as Project;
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

/** Shows the current `view` so a play function can assert a touch tap navigated into the project. */
function CurrentView() {
  const { view } = useThings();
  return (
    <div data-test-current-view={typeof view === 'object' ? view.project : view}>
      {typeof view === 'object' ? view.project : view}
    </div>
  );
}

// MOBILE_SPEC.md §6 touch interaction test #1: touch-tapping a project changes the view.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  render: args => (
    <FolderContainer items={[args.item as Project]}>
      <ItemsProject {...args} />
      <CurrentView />
    </FolderContainer>
  ),
  play: async ({ canvasElement }) => {
    const item = canvasElement.querySelector('.js-item') as HTMLElement;
    expect(item).toBeInTheDocument();

    tap(item);

    await waitFor(() => {
      expect(
        canvasElement.querySelector(`[data-test-current-view="${activeProject.id}"]`)
      ).toBeInTheDocument();
    });
  }
};

// MOBILE_SPEC.md §6 touch interaction test #6: desktop mouse behavior is unchanged — mouse down
// selects, double-click navigates into the project.
export const DesktopRegression: Story = {
  render: args => (
    <FolderContainer items={[args.item as Project]}>
      <ItemsProject {...args} />
      <CurrentView />
    </FolderContainer>
  ),
  play: async ({ canvasElement }) => {
    const item = canvasElement.querySelector('.js-item') as HTMLElement;

    fireEvent.mouseDown(item);
    await waitFor(() => expect(item.className).toContain('is-selected'));

    fireEvent.doubleClick(item);
    await waitFor(() => {
      expect(
        canvasElement.querySelector(`[data-test-current-view="${activeProject.id}"]`)
      ).toBeInTheDocument();
    });
  }
};
