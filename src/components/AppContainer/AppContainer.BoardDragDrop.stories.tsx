import type { Meta, StoryObj } from '@storybook/react-vite';
import { subDays } from 'date-fns';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import {
  dragOnto,
  moveMouseToPoint,
  startMouseDrag,
  waitForDropHighlight,
  waitForDropTarget,
  waitForInsertionLine
} from '../../test/drag';
import { AppContainer } from './AppContainer';
import { ViewOutlet } from '../Views';

// K4 (VIEWS_SPEC.md §1.3, KB11): the board's drag and drop, exercised through the real app shell — a
// real `ThingsProvider` store, `AppContainer`'s single `AppDndProvider`, and the same
// toast/`ConfirmPrompt`/`WhenOptions` UI the sidebar's drops trigger (`AppContainer.DragDrop.stories.tsx`
// has the lower-level sidebar/list equivalents; these are the board's). `view.kanban` is opt-in and off
// by default, so every story here pins it on via `parameters.flags` (see `ThingsApp.stories.tsx`'s
// `Board` story for why: the toolbar's per-flag control isn't addressable by a dotted flag key in a
// linked-to story's URL).

const meta: Meta<typeof AppContainer> = {
  title: 'Components/AppContainer/BoardDragDrop',
  component: AppContainer,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'board' } satisfies ThingsStoryParameters,
    flags: { 'view.kanban': true }
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

export default meta;

type Story = StoryObj<typeof AppContainer>;

function findCard(canvasElement: HTMLElement, itemId: string): HTMLElement {
  return canvasElement
    .querySelector(`[data-testid="kanban-card-${itemId}"]`)!
    .closest('.c-kanban-card-wrap') as HTMLElement;
}

function findColumn(canvasElement: HTMLElement, columnId: string): HTMLElement {
  return canvasElement.querySelector(`[data-testid="kanban-column-${columnId}"]`) as HTMLElement;
}

async function waitPastClickSuppression() {
  await new Promise(resolve => setTimeout(resolve, 100));
}

export const AnytimeToTodayMovesColumns: Story = {
  play: async ({ canvasElement }) => {
    const card = findCard(canvasElement, 'tskreadhabits00');
    const todayColumn = findColumn(canvasElement, 'today');

    await startMouseDrag(card);
    await dragOnto(todayColumn);

    // Moved out of Anytime, into Today.
    await waitFor(() => {
      const anytimeColumn = findColumn(canvasElement, 'anytime');
      expect(
        within(anytimeColumn).queryByTestId('kanban-card-tskreadhabits00')
      ).not.toBeInTheDocument();
      expect(within(todayColumn).getByTestId('kanban-card-tskreadhabits00')).toBeInTheDocument();
    });
  }
};

export const ProjectToInboxWarnsAndStays: Story = {
  play: async ({ canvasElement }) => {
    // `prjwebsite00000` ("Website Redesign") is `when: 'anytime'`, so it's an Anytime column card —
    // KB6 (VIEWS_SPEC.md §1.1): the board uses the sidebar's drop rules, so a project dropped on the
    // Inbox column is rejected the same way it would be dropped on the sidebar's Inbox nav link.
    const card = findCard(canvasElement, 'prjwebsite00000');
    const inboxColumn = findColumn(canvasElement, 'inbox');

    await startMouseDrag(card);
    await dragOnto(inboxColumn);

    const toast = await within(canvasElement.ownerDocument.body).findByText(
      "A project can't be moved to the Inbox"
    );
    expect(toast).toBeInTheDocument();

    // Stayed in Anytime.
    const anytimeColumn = findColumn(canvasElement, 'anytime');
    expect(within(anytimeColumn).getByTestId('kanban-card-prjwebsite00000')).toBeInTheDocument();
  }
};

export const DropOnDoneAsksToConfirm: Story = {
  play: async ({ canvasElement }) => {
    const card = findCard(canvasElement, 'tskweekendcamp0');
    const doneColumn = findColumn(canvasElement, 'done');

    await startMouseDrag(card);
    await dragOnto(doneColumn);

    const body = within(canvasElement.ownerDocument.body);
    await body.findByText("Complete 'Plan weekend camping trip'?");

    const confirmButton = body.getByText('Complete');
    await waitPastClickSuppression();
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(within(doneColumn).getByTestId('kanban-card-tskweekendcamp0')).toBeInTheDocument();
    });
  }
};

export const DropOnUpcomingOpensDateDialog: Story = {
  play: async ({ canvasElement }) => {
    const card = findCard(canvasElement, 'tskreadhabits00');
    const upcomingColumn = findColumn(canvasElement, 'upcoming');

    await startMouseDrag(card);
    await dragOnto(upcomingColumn);

    const body = within(canvasElement.ownerDocument.body);
    await body.findByText('Upcoming', { selector: '.c-dialog__title' });

    // Cancelling leaves the card where it was (still in Anytime, dialog closed).
    const cancelButton = body.getByRole('button', { name: 'Close' });
    await waitPastClickSuppression();
    fireEvent.click(cancelButton);

    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('.c-dialog')).not.toBeInTheDocument()
    );
    const anytimeColumn = findColumn(canvasElement, 'anytime');
    expect(within(anytimeColumn).getByTestId('kanban-card-tskreadhabits00')).toBeInTheDocument();
  }
};

// K5 (VIEWS_SPEC.md §1.10, KB15): dragging a canceled card out of Done reopens it (`status: 'new'`), not
// just completed ones — a board-level check for the reducer-level tests in `reducer.test.ts`.
export const CanceledCardFromDoneReopensInToday: Story = {
  parameters: {
    things: {
      initialData: {
        ...sampleData,
        tasks: sampleData.tasks.map(task =>
          task.id === 'tskcanceled0000' ? { ...task, processedAt: subDays(new Date(), 1) } : task
        )
      },
      initialView: 'board'
    } satisfies ThingsStoryParameters,
    flags: { 'view.kanban': true }
  },
  play: async ({ canvasElement }) => {
    const doneColumn = findColumn(canvasElement, 'done');
    const card = await waitFor(() => findCard(canvasElement, 'tskcanceled0000'));
    expect(within(doneColumn).getByTestId('kanban-card-tskcanceled0000')).toBeInTheDocument();

    const todayColumn = findColumn(canvasElement, 'today');
    await startMouseDrag(card);
    await dragOnto(todayColumn);

    await waitFor(() => {
      expect(
        within(doneColumn).queryByTestId('kanban-card-tskcanceled0000')
      ).not.toBeInTheDocument();
      expect(within(todayColumn).getByTestId('kanban-card-tskcanceled0000')).toBeInTheDocument();
    });
  }
};

export const ReorderWithinToday: Story = {
  play: async ({ canvasElement }) => {
    const todayColumn = findColumn(canvasElement, 'today');
    const first = findCard(canvasElement, 'tskstandup00000');
    const second = findCard(canvasElement, 'tsktaxdocs00000');

    await startMouseDrag(first);
    const secondRect = second.getBoundingClientRect();
    fireEvent.mouseMove(document, {
      clientX: secondRect.x + 10,
      clientY: secondRect.y + secondRect.height - 2
    });
    await waitForDropTarget(second);
    fireEvent.mouseUp(document);

    // Reordered in place -- both still in Today, order swapped (asserted via DOM order, since this is
    // the real store/reducer, not a spy).
    await waitFor(() => {
      const cards = Array.from(todayColumn.querySelectorAll('[data-testid^="kanban-card-"]')).map(
        el => el.getAttribute('data-testid')
      );
      expect(cards.indexOf('kanban-card-tsktaxdocs00000')).toBeLessThan(
        cards.indexOf('kanban-card-tskstandup00000')
      );
    });
  }
};

// K5 (VIEWS_SPEC.md §1.3/§1.10, KB16): a cross-column drop landing between two cards in the target
// column lands exactly there (`moveToColumn`'s position), not just wherever its existing `order` key
// happens to put it (K4's behavior). Today already has `tskstandup00000` then `tsktaxdocs00000`
// (fixtures/sampleData.ts) -- dropping an Anytime card just above `tsktaxdocs00000`'s top edge should
// insert it between the two.
export const DropsBetweenTwoTodayCards: Story = {
  play: async ({ canvasElement }) => {
    const card = findCard(canvasElement, 'tskreadhabits00');
    const todayColumn = findColumn(canvasElement, 'today');
    const secondTodayCard = findCard(canvasElement, 'tsktaxdocs00000');

    await startMouseDrag(card);

    const secondRect = secondTodayCard.getBoundingClientRect();
    fireEvent.mouseMove(document, {
      clientX: secondRect.x + secondRect.width / 2,
      // Just inside the top edge, above its vertical center -- registers as "insert before this card".
      clientY: secondRect.y + 4
    });
    await waitForDropHighlight(todayColumn);
    fireEvent.mouseUp(document);

    await waitFor(() => {
      const ids = Array.from(todayColumn.querySelectorAll('[data-testid^="kanban-card-"]')).map(
        el => el.getAttribute('data-testid')
      );
      expect(ids).toEqual([
        'kanban-card-tskstandup00000',
        'kanban-card-tskreadhabits00',
        'kanban-card-tsktaxdocs00000'
      ]);
    });
  }
};

function cardIds(column: HTMLElement): (string | null)[] {
  return Array.from(column.querySelectorAll('[data-testid^="kanban-card-"]')).map(el =>
    el.getAttribute('data-testid')
  );
}

// K5 (KB16): while a card is held over another column, an insertion line shows the exact slot it will land
// in (`computeBoardDropPosition`, the same function the drop uses). Holds mid-drag, then releases to check
// the drop lands at the indicated index.
export const InsertionLineBetweenTwoCards: Story = {
  play: async ({ canvasElement }) => {
    const card = findCard(canvasElement, 'tskreadhabits00');
    const todayColumn = findColumn(canvasElement, 'today');
    const first = findCard(canvasElement, 'tskstandup00000');
    const second = findCard(canvasElement, 'tsktaxdocs00000');

    await startMouseDrag(card);
    const secondRect = second.getBoundingClientRect();
    moveMouseToPoint(secondRect.x + secondRect.width / 2, secondRect.y + 4);

    const line = await waitForInsertionLine(todayColumn);
    expect(line).toHaveAttribute('data-before-id', 'tsktaxdocs00000');
    expect(line).toHaveAttribute('data-after-id', 'tskstandup00000');
    const lineY = line.getBoundingClientRect().top;
    expect(lineY).toBeGreaterThanOrEqual(first.getBoundingClientRect().bottom - 1);
    expect(lineY).toBeLessThanOrEqual(second.getBoundingClientRect().top + 1);

    fireEvent.mouseUp(document);
    await waitFor(() => {
      if (cardIds(todayColumn).indexOf('kanban-card-tskreadhabits00') !== 1) {
        throw new Error('not dropped at the indicated index yet');
      }
    });
    await waitFor(() =>
      expect(todayColumn.querySelector('[data-testid="kanban-insertion-line"]')).toBeNull()
    );
  }
};

export const InsertionLineAtTopOfEmptyColumn: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: sampleData.tasks.filter(task => !task.isInbox) },
      initialView: 'board'
    } satisfies ThingsStoryParameters,
    flags: { 'view.kanban': true }
  },
  play: async ({ canvasElement }) => {
    const card = findCard(canvasElement, 'tskreadhabits00');
    const inboxColumn = findColumn(canvasElement, 'inbox');
    expect(cardIds(inboxColumn)).toEqual([]);

    await startMouseDrag(card);
    const rect = inboxColumn.getBoundingClientRect();
    moveMouseToPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);

    const line = await waitForInsertionLine(inboxColumn);
    expect(line).not.toHaveAttribute('data-before-id');
    expect(line).not.toHaveAttribute('data-after-id');
    const body = inboxColumn.querySelector('.c-kanban-column__body')!;
    expect(line.getBoundingClientRect().top - body.getBoundingClientRect().top).toBeLessThan(10);

    fireEvent.mouseUp(document);
    await waitFor(() => {
      if (!within(inboxColumn).queryByTestId('kanban-card-tskreadhabits00')) {
        throw new Error('not dropped yet');
      }
    });
  }
};

export const NoInsertionLineOverDoneOrInvalidTarget: Story = {
  play: async ({ canvasElement }) => {
    const doneColumn = findColumn(canvasElement, 'done');
    const card = findCard(canvasElement, 'tskreadhabits00');

    await startMouseDrag(card);
    const doneRect = doneColumn.getBoundingClientRect();
    moveMouseToPoint(doneRect.x + doneRect.width / 2, doneRect.y + doneRect.height / 2);
    await waitForDropHighlight(doneColumn);
    expect(canvasElement.querySelector('[data-testid="kanban-insertion-line"]')).toBeNull();
    // Left mid-drag on purpose: releasing over Done would open the confirm prompt.
  }
};

export const NoInsertionLineOverInvalidTarget: Story = {
  play: async ({ canvasElement }) => {
    const inboxColumn = findColumn(canvasElement, 'inbox');
    // A project can't go to the Inbox (KB6): the column is flagged invalid and shows no line.
    await startMouseDrag(findCard(canvasElement, 'prjwebsite00000'));
    const rect = inboxColumn.getBoundingClientRect();
    moveMouseToPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await waitFor(() => expect(inboxColumn).toHaveClass('is-drop-invalid'));
    expect(canvasElement.querySelector('[data-testid="kanban-insertion-line"]')).toBeNull();
    fireEvent.mouseUp(document);
  }
};

// K5 (VIEWS_SPEC.md §1.4, KB18): double-click opens a task -- here, in the real app shell, that's the
// shared modal (`AppContainer`'s `ModalDialog`), unlike `KanbanBoard.stories.tsx`'s own stand-alone
// story (no `ModalDialog` there to show anything).
export const DoubleClickOpensTaskEditor: Story = {
  play: async ({ canvasElement }) => {
    const card = findCard(canvasElement, 'tskstandup00000');
    fireEvent.mouseDown(card);
    fireEvent.doubleClick(card);

    // A plain thrown `Error` (not a failing `expect()`) drives the retry: opening the modal involves an
    // extra render pass (the `taskEditor.task` effect in `KanbanBoard.tsx`), so this can genuinely take
    // more than one attempt -- and a failing instrumented `expect()` inside a retrying `waitFor` gets
    // reported as a page `console.error` even once a later attempt succeeds.
    const titleInput = await waitFor(() => {
      const input = canvasElement.ownerDocument.querySelector('[data-test-task-name-input]');
      if (!input) {
        throw new Error('task editor not open yet');
      }
      return input;
    });
    expect(titleInput).toBeInTheDocument();
  }
};

// Opens the stand-up card's editor and renames it; resolves once the editor's name input is in the DOM.
async function openEditorAndRename(canvasElement: HTMLElement, name: string) {
  const card = findCard(canvasElement, 'tskstandup00000');
  fireEvent.mouseDown(card);
  fireEvent.doubleClick(card);
  const input = await waitFor(() => {
    const element = canvasElement.ownerDocument.querySelector<HTMLInputElement>(
      '[data-test-task-name-input]'
    );
    if (!element) {
      throw new Error('task editor not open yet');
    }
    return element;
  });
  fireEvent.change(input, { target: { value: name } });
}

async function waitForCardText(canvasElement: HTMLElement, text: string) {
  await waitFor(() => {
    const document = canvasElement.ownerDocument;
    if (document.querySelector('.c-dialog')) {
      throw new Error('dialog still open');
    }
    if (!findCard(canvasElement, 'tskstandup00000').textContent?.includes(text)) {
      throw new Error(`card doesn't show "${text}" yet`);
    }
  });
}

/** Closing the board's task editor with its close button saves the edit (the dialog used to commit a
 * stale draft on Done and drop it on close, so the card kept its old value). */
export const EditorSavesOnCloseButton: Story = {
  play: async ({ canvasElement }) => {
    await openEditorAndRename(canvasElement, 'Stand-up, renamed');
    const close = canvasElement.ownerDocument.querySelector<HTMLElement>('.c-dialog__button');
    if (!close) {
      throw new Error('no close button');
    }
    fireEvent.click(close);
    await waitForCardText(canvasElement, 'Stand-up, renamed');
    expect(findCard(canvasElement, 'tskstandup00000')).toHaveTextContent('Stand-up, renamed');
  }
};

/** Clicking outside the dialog saves the edit too. */
export const EditorSavesOnClickOutside: Story = {
  play: async ({ canvasElement }) => {
    await openEditorAndRename(canvasElement, 'Stand-up, from outside');
    const scrim = canvasElement.ownerDocument.querySelector<HTMLElement>('.c-dialog');
    if (!scrim) {
      throw new Error('no dialog');
    }
    fireEvent.click(scrim);
    await waitForCardText(canvasElement, 'Stand-up, from outside');
    expect(findCard(canvasElement, 'tskstandup00000')).toHaveTextContent('Stand-up, from outside');
  }
};
