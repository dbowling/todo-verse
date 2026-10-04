import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { Task } from '../../models/types';
import { tap } from '../../test/touch';
import { startMouseDrag, waitForDropTarget } from '../../test/drag';
import { KanbanBoard } from './KanbanBoard';
import { groupIntoColumns, BOARD_COLUMN_IDS } from './boardColumns';
import { COLUMN_META } from './KanbanColumn';
import { EMPTY_USER_SETTINGS } from '../../models/preferences';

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
    importance: null,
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
    columns: groupIntoColumns(
      { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS },
      now
    ),
    data: { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS }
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
        tags: sampleData.tags,
        settings: EMPTY_USER_SETTINGS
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

// K4 (VIEWS_SPEC.md §1.3, KB11): "stand-alone stories use `DndScope`" -- no `AppDndProvider` here, so a
// cross-column drop couldn't resolve (nothing supplies `resolveDrop`'s handlers/ui), but within-column
// reordering works the same as any other sortable list, via `DndScope`'s own local `DndContext`.
export const ReorderWithinColumn: Story = {
  args: { reorderItems: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const today = canvas.getByTestId('kanban-column-today');
    const firstWrap = within(today)
      .getByTestId('kanban-card-tskstandup00000')
      .closest('.c-kanban-card-wrap') as HTMLElement;
    const secondWrap = within(today)
      .getByTestId('kanban-card-tsktaxdocs00000')
      .closest('.c-kanban-card-wrap') as HTMLElement;

    // Let the test harness's own viewport/layout settle (it can still fire a `resize` shortly after
    // mount) before starting the drag -- dnd-kit's sensors cancel an in-progress drag on `resize`
    // (mirrors `SidebarNav.stories.tsx`'s `MouseDragReorders`).
    await new Promise(resolve => setTimeout(resolve, 100));

    await startMouseDrag(firstWrap);
    const secondRect = secondWrap.getBoundingClientRect();
    fireEvent.mouseMove(document, {
      clientX: secondRect.x + 10,
      clientY: secondRect.y + secondRect.height - 2
    });
    await waitForDropTarget(secondWrap);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(args.reorderItems).toHaveBeenCalledWith(['tsktaxdocs00000', 'tskstandup00000'])
    );
  }
};

// K5 (VIEWS_SPEC.md §1.4, KB18): click selects a card, so several can be dragged together
// (`resolveDragIds` already handles a multi-item drag once the selection contains more than this card).
// Opening (double-click/Enter) needs `AppContainer`'s `ModalDialog` to actually show anything -- this
// stand-alone story has none, so that half is covered by `AppContainer.BoardDragDrop.stories.tsx`
// instead, alongside the rest of the real-app-shell board behavior.
export const CardSelection: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // A plain thrown `Error` (not an `expect()` failure) drives the retry here — under a production
    // build this component's chunk can still be loading when the play function starts, so the lookup
    // itself needs a moment; a failing *instrumented* `expect()` call gets reported to the Interactions
    // panel (and, by `check-storybook-build.mjs`'s standards, counts as a page `console.error`) even once
    // a later retry succeeds, so only a condition already known to hold is ever asserted with `expect()`.
    const cardWrap = await waitFor(() => {
      const today = canvas.getByTestId('kanban-column-today');
      const card = within(today)
        .getByTestId('kanban-card-tskstandup00000')
        .closest('.c-kanban-card-wrap');
      if (!card) {
        throw new Error('board card not mounted yet');
      }
      return card as HTMLElement;
    });

    fireEvent.mouseDown(cardWrap);
    await waitFor(() => {
      if (!cardWrap.classList.contains('is-selected')) {
        throw new Error('card not selected yet');
      }
    });
    expect(cardWrap).toHaveClass('is-selected');
  }
};
