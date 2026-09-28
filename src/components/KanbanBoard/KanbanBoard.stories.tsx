import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { Task } from '../../models/types';
import { tap } from '../../test/touch';
import { KanbanBoard } from './KanbanBoard';
import { groupIntoColumns, BOARD_COLUMN_IDS } from './boardColumns';
import { COLUMN_META } from './KanbanColumn';

// K1/K2 (VIEWS_SPEC.md §1.2/§1.4/§1.5/§1.8): the board mockup, fed `src/fixtures/sampleData.ts`. Every
// fixture column is naturally non-empty already (see the K2 report), so `EmptyColumns` below is the only
// story that supplies its own (empty) data.

const now = new Date();

function manyAnytimeTasks(count: number): Task[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `tskmany${String(index).padStart(8, '0')}`,
    kind: 'task',
    name: `Sample anytime task ${index + 1}`,
    notes: '',
    order: `m${String(index).padStart(3, '0')}`,
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: now,
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null
  }));
}

const meta: Meta<typeof KanbanBoard> = {
  title: 'Components/KanbanBoard',
  component: KanbanBoard,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: {
    columns: groupIntoColumns(sampleData, now),
    data: sampleData,
    now
  }
};

export default meta;

type Story = StoryObj<typeof KanbanBoard>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    for (const id of BOARD_COLUMN_IDS) {
      const column = canvas.getByTestId(`kanban-column-${id}`);
      expect(within(column).getByText(COLUMN_META[id].label)).toBeInTheDocument();
    }
  }
};

export const EmptyColumns: Story = {
  args: {
    columns: groupIntoColumns({ tasks: [], projects: [], tags: [] }, now),
    data: { tasks: [], projects: [], tags: [] }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const inbox = canvas.getByTestId('kanban-column-inbox');
    expect(within(inbox).getByText('Inbox Zero')).toBeInTheDocument();

    const today = canvas.getByTestId('kanban-column-today');
    expect(within(today).getByText('Nothing here')).toBeInTheDocument();
  }
};

// KB13 (VIEWS_SPEC.md §1.1): 30 anytime tasks (plus the fixture's own) caps the Anytime column at its
// first 25 cards, with a "Show N more" button that reveals the rest.
export const ManyCards: Story = {
  args: {
    columns: groupIntoColumns(
      {
        tasks: [...sampleData.tasks, ...manyAnytimeTasks(30)],
        projects: sampleData.projects,
        tags: sampleData.tags
      },
      now
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const anytime = within(canvas.getByTestId('kanban-column-anytime'));

    const cards = anytime.getAllByTestId(/^kanban-card-/);
    expect(cards).toHaveLength(25);

    const showMore = anytime.getByRole('button', { name: /Show \d+ more/ });
    showMore.click();

    await waitFor(() => {
      expect(anytime.getAllByTestId(/^kanban-card-/).length).toBeGreaterThan(25);
    });
    expect(anytime.queryByRole('button', { name: /Show \d+ more/ })).not.toBeInTheDocument();
  }
};

export const Mobile: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tabs = canvas.getByRole('tablist', { name: 'Board columns' });
    expect(tabs).toBeInTheDocument();

    const inboxTab = within(tabs).getByRole('tab', { name: /Inbox/ });
    expect(inboxTab).toHaveAttribute('aria-selected', 'true');

    // Tapping a tab selects it (K5/K7 give the scroller an actual scroll position to assert against, once
    // real data makes the board wide enough to need one in the built Storybook's fixed-size viewport too).
    const someTab = within(tabs).getByRole('tab', { name: /Someday/ });
    tap(someTab);
    // `tap()` fires raw DOM events (no `act()`/flush like `userEvent`), and production React (built
    // Storybook, `mise run check`'s gate) doesn't flush `setActiveTab` synchronously the way dev React
    // does under `npm test` -- `waitFor` polls instead of asserting on the very next tick
    // (CONVERSION_SPEC.md rule 6).
    await waitFor(() => expect(someTab).toHaveAttribute('aria-selected', 'true'));
    await waitFor(() => expect(inboxTab).toHaveAttribute('aria-selected', 'false'));
  }
};
