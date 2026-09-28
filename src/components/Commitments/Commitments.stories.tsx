import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { Project } from '../../models/types';
import { sampleData, sampleOverdueTask } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ItemsProject } from '../ItemsProject';
import { ItemsTask } from '../ItemsTask';
import { KanbanCard } from '../KanbanBoard/KanbanCard';
import { CommittedBadge } from './CommittedBadge';

// E1 (VIEWS_SPEC.md §2.5, EM5): the committed marker on its own, on a list row, a board card and a project
// row, with the flag on and off. `tsktaxdocs00000` is committed and overdue in the sample data
// (`item.importance`, E5); `prjwebsite00000` is committed here by overriding its importance. The full flows
// (commit, uncommit, sorting) are in `AppContainer.Commitments.stories.tsx`.

const overdue = sampleOverdueTask;
const project: Project = {
  ...sampleData.projects.find(p => p.id === 'prjwebsite00000')!,
  importance: 'committed'
};
const now = new Date();

const meta: Meta<typeof CommittedBadge> = {
  title: 'Components/Commitments/CommittedBadge',
  component: CommittedBadge,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters,
    flags: { 'item.commitments': true }
  },
  args: { item: overdue }
};

export default meta;

type Story = StoryObj<typeof CommittedBadge>;

const compact = { globals: { viewport: { value: 'iphone16' } } };

export const Default: Story = {
  play: async ({ canvasElement }) => {
    expect(
      within(canvasElement).getByRole('img', { name: /^Committed, due / })
    ).toBeInTheDocument();
  }
};

// Only a task that is committed shows one: this one is not.
export const NotCommitted: Story = {
  args: { item: sampleData.tasks.find(task => task.id === 'tskstandup00000')! },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('img')).toBeNull();
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'item.commitments': false } },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('img')).toBeNull();
  }
};

export const OnAListRow: Story = {
  render: () => (
    <div className="c-folder">
      <ItemsTask task={overdue} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector('.js-item')!;
    expect(within(row as HTMLElement).getByRole('img', { name: /^Committed, due / })).toBeVisible();
  }
};

export const OnAListRowMobile: Story = { ...OnAListRow, ...compact };

export const OnAListRowFlagOff: Story = {
  ...OnAListRow,
  parameters: { flags: { 'item.commitments': false } },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('img', { name: /^Committed/ })).toBeNull();
  }
};

export const OnAProjectRow: Story = {
  render: () => (
    <div className="c-folder">
      <ItemsProject item={project} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByRole('img', { name: /^Committed, due / })).toBeVisible();
  }
};

export const OnABoardCard: Story = {
  render: () => (
    <div style={{ width: 272 }}>
      <KanbanCard item={overdue} data={sampleData} now={now} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByRole('img', { name: /^Committed, due / })).toBeVisible();
  }
};

export const OnABoardCardMobile: Story = { ...OnABoardCard, ...compact };

export const OnABoardCardFlagOff: Story = {
  ...OnABoardCard,
  parameters: { flags: { 'item.commitments': false } },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('img', { name: /^Committed/ })).toBeNull();
  }
};

export const OnAProjectBoardCard: Story = {
  render: () => (
    <div style={{ width: 272 }}>
      <KanbanCard item={project} data={sampleData} now={now} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByRole('img', { name: /^Committed, due / })).toBeVisible();
  }
};
