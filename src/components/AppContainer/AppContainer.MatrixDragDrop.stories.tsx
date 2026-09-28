import type { Meta, StoryObj } from '@storybook/react-vite';
import { addDays, startOfDay } from 'date-fns';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsData } from '../../models/types';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AppContainer } from './AppContainer';
import { ViewOutlet } from '../Views';

// E3 (VIEWS_SPEC.md §2.4, EM12): the matrix's drag and drop, through the real app shell — a real
// `ThingsProvider` store, `AppContainer`'s single `AppDndProvider`, the app-level mock importance, and
// the same modal the sidebar's drops use. One story per row of the §2.4 table, plus a drop on a sidebar
// list and the I/T/U/A/S/D keys. `view.eisenhower` is opt-in, so every story pins it on (see
// `ThingsApp.stories.tsx`'s `Matrix`), and so is `item.commitments` (EM14: off, there are no commitments).
//
// Where the sample data (`fixtures/sampleData.ts` + `sampleImportance`) puts things:
//   Do        tsktaxdocs00000 (committed, overdue)
//   Schedule  tskstandup00000, tskdentist00000, tskrenewpass000 (important, no/far deadlines), ...
//   Eliminate tskbirthday0000 (not important)
//   Unsorted  tskreplysarah00 (undecided)

const meta: Meta<typeof AppContainer> = {
  title: 'Components/AppContainer/MatrixDragDrop',
  component: AppContainer,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'matrix' } satisfies ThingsStoryParameters,
    flags: { 'view.eisenhower': true, 'item.commitments': true }
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

export default meta;

type Story = StoryObj<typeof AppContainer>;

// Retry predicates throw a plain Error rather than calling `expect()`: a failing instrumented `expect()`
// inside a retrying `waitFor` is reported as a page `console.error` even once a later attempt succeeds,
// which the built-Storybook gate (`npm run test:storybook-build`) treats as a failure. Every step is
// awaited (CONVERSION_SPEC.md rule 6): production React doesn't flush synchronously.
async function until(check: () => boolean, message: string) {
  await waitFor(() => {
    if (!check()) {
      throw new Error(message);
    }
  });
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function findCard(root: HTMLElement, itemId: string): HTMLElement {
  return root
    .querySelector(`[data-testid="kanban-card-${itemId}"]`)!
    .closest('.c-kanban-card-wrap') as HTMLElement;
}

const cellOf = (root: HTMLElement, cell: string) =>
  root.querySelector(`[data-testid="matrix-cell-${cell}"]`) as HTMLElement;

const hasCard = (root: HTMLElement, cell: string, itemId: string) =>
  cellOf(root, cell).querySelector(`[data-testid="kanban-card-${itemId}"]`) !== null;

async function inCell(root: HTMLElement, cell: string, itemId: string) {
  await until(() => hasCard(root, cell, itemId), `${itemId} is not in ${cell} yet`);
}

async function startDrag(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  fireEvent.mouseDown(element, { button: 0, clientX: rect.x + 10, clientY: rect.y + 5 });
  fireEvent.mouseMove(document, { clientX: rect.x + 10, clientY: rect.y + 15 });
  await until(() => element.classList.contains('is-dragging'), 'drag has not started');
}

/** Moves the dragged card over `target` (a cell or a sidebar link), waits for its highlight, drops. */
async function dropOn(target: HTMLElement) {
  const rect = target.getBoundingClientRect();
  fireEvent.mouseMove(document, {
    clientX: rect.x + rect.width / 2,
    clientY: rect.y + Math.min(rect.height / 2, 60)
  });
  await until(() => target.classList.contains('is-drop-target'), 'no drop highlight yet');
  fireEvent.mouseUp(document);
}

async function drag(root: HTMLElement, itemId: string, toCell: string) {
  await startDrag(findCard(root, itemId));
  await dropOn(cellOf(root, toCell));
}

const dialog = (root: HTMLElement) => root.ownerDocument.querySelector('.c-dialog');
const body = (root: HTMLElement) => within(root.ownerDocument.body);

async function dialogOpen(root: HTMLElement) {
  await until(() => dialog(root) !== null, 'dialog has not opened');
  // A dialog opened by a drop swallows the drop's own trailing click for a moment.
  await sleep(100);
}

async function closeDialog(root: HTMLElement) {
  fireEvent.click(body(root).getByRole('button', { name: 'Close' }));
  await until(() => dialog(root) === null, 'dialog has not closed');
}

function dataWithDeadlines(deadlines: Record<string, Date | null>): ThingsData {
  return {
    ...sampleData,
    tasks: sampleData.tasks.map(task =>
      task.id in deadlines ? { ...task, deadline: deadlines[task.id] } : task
    )
  };
}

const today = startOfDay(new Date());

// §2.4 "into an Important quadrant": undecided becomes important, no questions asked.
export const IntoImportantSetsImportance: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'unsorted', 'tskreplysarah00');
    await drag(canvasElement, 'tskreplysarah00', 'schedule');

    await inCell(canvasElement, 'schedule', 'tskreplysarah00');
    expect(hasCard(canvasElement, 'unsorted', 'tskreplysarah00')).toBe(false);
    expect(dialog(canvasElement)).toBeNull();
  }
};

// §2.4 "unchanged if already important or committed": Do -> Schedule for a committed item is a
// deadline question (see below), but Schedule -> Do for a committed one keeps it committed.
export const CommittedStaysCommittedBetweenImportantQuadrants: Story = {
  parameters: {
    things: {
      initialData: dataWithDeadlines({ tsktaxdocs00000: addDays(today, 3) }),
      initialView: 'matrix'
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'schedule', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'do');

    // Not urgent now, so it asks for a deadline in the window; today is the default.
    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByText('Due today'));

    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    expect(
      within(cellOf(canvasElement, 'do')).getByRole('img', { name: /^Committed, due/ })
    ).toBeInTheDocument();
  }
};

// §2.4 "into a Not-important quadrant": not important, no questions for an ordinary item.
export const IntoNotImportantSetsNotImportant: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'schedule', 'tskstandup00000');
    await drag(canvasElement, 'tskstandup00000', 'eliminate');

    await inCell(canvasElement, 'eliminate', 'tskstandup00000');
    expect(dialog(canvasElement)).toBeNull();
  }
};

// §2.4 / EM15: "a committed item asks first, since this uncommits it" — the one uncommit dialog. Cancelling
// keeps it where it was; Keep deadline moves it (into Delegate it is already urgent, so no deadline
// question follows).
export const CommittedIntoNotImportantAsksFirst: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'delegate');

    await dialogOpen(canvasElement);
    // Delegate is for urgent items, so the deadline stays: nothing to remove.
    expect(body(canvasElement).getByText(/Uncommit 'Submit tax documents'\?/)).toBeInTheDocument();
    expect(body(canvasElement).queryByRole('button', { name: 'Remove deadline' })).toBeNull();
    await closeDialog(canvasElement);
    expect(hasCard(canvasElement, 'do', 'tsktaxdocs00000')).toBe(true);

    await drag(canvasElement, 'tsktaxdocs00000', 'delegate');
    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByRole('button', { name: 'Uncommit' }));

    await inCell(canvasElement, 'delegate', 'tsktaxdocs00000');
    expect(
      within(cellOf(canvasElement, 'delegate')).queryByRole('img', { name: /^Committed, due/ })
    ).toBeNull();
    await until(() => dialog(canvasElement) === null, 'dialog has not closed');
  }
};

// EM15: into Not important / Not urgent the same dialog offers Keep deadline (default), Remove deadline
// and Cancel — one dialog, merged with the drop's own question. Keep: the drop's own deadline question
// follows when the item is urgent (it is: overdue); Remove: the deadline is gone, so nothing more asks.
export const CommittedIntoEliminateKeepsOrRemovesTheDeadline: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'eliminate');

    await dialogOpen(canvasElement);
    expect(
      body(canvasElement).getByText("Uncommit 'Submit tax documents'. Also remove its deadline?")
    ).toBeInTheDocument();
    await until(
      () =>
        document.activeElement ===
        body(canvasElement).getByRole('button', { name: 'Keep deadline' }),
      'Keep deadline is not focused'
    );
    fireEvent.click(body(canvasElement).getByRole('button', { name: 'Remove deadline' }));

    // Removed: no "pick a later date" question, the card is just in Eliminate without a deadline.
    await inCell(canvasElement, 'eliminate', 'tsktaxdocs00000');
    await until(() => dialog(canvasElement) === null, 'dialog has not closed');
    expect(
      findCard(canvasElement, 'tsktaxdocs00000').querySelector('.c-kanban-card__deadline')
    ).toBeNull();
  }
};

export const CommittedIntoEliminateKeepDeadlineKeepsIt: Story = {
  parameters: {
    things: {
      initialData: dataWithDeadlines({ tsktaxdocs00000: addDays(today, 3) }),
      initialView: 'matrix'
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'schedule', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'eliminate');

    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByRole('button', { name: 'Keep deadline' }));

    // Already not urgent (three days out): it lands in Eliminate with its deadline and no badge.
    await inCell(canvasElement, 'eliminate', 'tsktaxdocs00000');
    await until(() => dialog(canvasElement) === null, 'dialog has not closed');
    const card = findCard(canvasElement, 'tsktaxdocs00000');
    expect(card.querySelector('.c-kanban-card__deadline')).toBeInTheDocument();
    expect(card.querySelector('[data-testid="committed-badge"]')).toBeNull();
  }
};

export const CommittedIntoEliminateKeepThenAsksForALaterDate: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'eliminate');

    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByRole('button', { name: 'Keep deadline' }));

    // Overdue is still urgent, so the drop's own deadline question follows (one dialog each, in turn).
    await until(
      () => body(canvasElement).queryByTestId('matrix-deadline-prompt') !== null,
      'no deadline question'
    );
    expect(body(canvasElement).getByText('Remove deadline')).toBeInTheDocument();
    await closeDialog(canvasElement);
    expect(hasCard(canvasElement, 'do', 'tsktaxdocs00000')).toBe(true);
  }
};

export const CommittedIntoEliminateCancel: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'eliminate');

    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByRole('button', { name: 'Cancel' }));
    await until(() => dialog(canvasElement) === null, 'dialog has not closed');
    expect(hasCard(canvasElement, 'do', 'tsktaxdocs00000')).toBe(true);
    expect(dialog(canvasElement)).toBeNull();
  }
};

// EM14: with `item.commitments` off a stored `committed` reads as `important`: no badge, and moving it
// into Not important or Unsorted asks nothing — it just changes importance.
export const CommittedDropsAskNothingWithCommitmentsOff: Story = {
  parameters: { flags: { 'view.eisenhower': true, 'item.commitments': false } },
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    expect(
      within(cellOf(canvasElement, 'do')).queryByRole('img', { name: /^Committed/ })
    ).toBeNull();

    await drag(canvasElement, 'tsktaxdocs00000', 'delegate');
    await inCell(canvasElement, 'delegate', 'tsktaxdocs00000');
    expect(dialog(canvasElement)).toBeNull();

    await drag(canvasElement, 'tsktaxdocs00000', 'unsorted');
    await inCell(canvasElement, 'unsorted', 'tsktaxdocs00000');
    expect(dialog(canvasElement)).toBeNull();
  }
};

// §2.4 "into an Urgent quadrant, not urgent now": asks for a deadline inside the window; cancelling puts
// the card back.
export const IntoUrgentAsksForADeadline: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'schedule', 'tskstandup00000');
    await drag(canvasElement, 'tskstandup00000', 'do');

    await dialogOpen(canvasElement);
    expect(canvasElement.ownerDocument.querySelector('.ember-power-calendar')).toBeInTheDocument();
    // Only today is selectable in the calendar.
    expect(
      canvasElement.ownerDocument.querySelectorAll('.ember-power-calendar-day--interactive')
    ).toHaveLength(1);
    await closeDialog(canvasElement);
    expect(hasCard(canvasElement, 'schedule', 'tskstandup00000')).toBe(true);

    await drag(canvasElement, 'tskstandup00000', 'do');
    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByText('Due today'));

    await inCell(canvasElement, 'do', 'tskstandup00000');
    // The deadline is real (`setItemsDeadline`), so the card now shows one.
    expect(
      findCard(canvasElement, 'tskstandup00000').querySelector('.c-kanban-card__deadline')
    ).toBeInTheDocument();
  }
};

// §2.4: a drop that needs both an importance and a deadline change applies both, after the prompt.
export const UndecidedIntoUrgentChangesBothTogether: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'unsorted', 'tskreplysarah00');
    await drag(canvasElement, 'tskreplysarah00', 'do');
    await dialogOpen(canvasElement);

    // Nothing has changed while the question is open.
    expect(hasCard(canvasElement, 'unsorted', 'tskreplysarah00')).toBe(true);
    fireEvent.click(body(canvasElement).getByText('Due today'));

    await inCell(canvasElement, 'do', 'tskreplysarah00');
    expect(hasCard(canvasElement, 'unsorted', 'tskreplysarah00')).toBe(false);
    expect(
      findCard(canvasElement, 'tskreplysarah00').querySelector('.c-kanban-card__deadline')
    ).toBeInTheDocument();
  }
};

// §2.4 "out of Urgent into Not urgent": a later deadline, or clear it.
export const OutOfUrgentCanClearTheDeadline: Story = {
  parameters: {
    things: {
      initialData: dataWithDeadlines({ tskdentist00000: today }),
      initialView: 'matrix'
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tskdentist00000');
    await drag(canvasElement, 'tskdentist00000', 'schedule');

    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByText('Remove deadline'));

    await inCell(canvasElement, 'schedule', 'tskdentist00000');
    expect(
      findCard(canvasElement, 'tskdentist00000').querySelector('.c-kanban-card__deadline')
    ).toBeNull();
  }
};

export const OutOfUrgentCanPickALaterDate: Story = {
  parameters: {
    things: {
      initialData: dataWithDeadlines({ tskdentist00000: today }),
      initialView: 'matrix'
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tskdentist00000');
    await drag(canvasElement, 'tskdentist00000', 'schedule');

    await dialogOpen(canvasElement);
    // The calendar is limited to tomorrow onwards; the first selectable day is tomorrow.
    const tomorrow = canvasElement.ownerDocument.querySelector(
      '.ember-power-calendar-day--interactive'
    ) as HTMLElement;
    fireEvent.click(tomorrow);

    await inCell(canvasElement, 'schedule', 'tskdentist00000');
    expect(
      findCard(canvasElement, 'tskdentist00000').querySelector('.c-kanban-card__deadline')
    ).toBeInTheDocument();
  }
};

// §2.4: "clearing is refused for a committed item"; cancelling puts the card back.
export const CommittedCannotClearItsDeadline: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'schedule');

    await dialogOpen(canvasElement);
    expect(body(canvasElement).queryByText('Remove deadline')).toBeNull();
    expect(body(canvasElement).getByText(/committed item needs a deadline/)).toBeInTheDocument();
    await closeDialog(canvasElement);

    expect(hasCard(canvasElement, 'do', 'tsktaxdocs00000')).toBe(true);
  }
};

// §2.4 "into Unsorted": importance null, the deadline untouched (so an urgent item is marked in the tray).
// A committed item asks first (owner, 2026-09-28); cancelling leaves it, confirming moves it.
export const IntoUnsortedKeepsTheDeadline: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'unsorted');

    await dialogOpen(canvasElement);
    expect(
      body(canvasElement).getByText("Uncommit 'Submit tax documents'. Also remove its deadline?")
    ).toBeInTheDocument();
    await closeDialog(canvasElement);
    expect(hasCard(canvasElement, 'do', 'tsktaxdocs00000')).toBe(true);

    await drag(canvasElement, 'tsktaxdocs00000', 'unsorted');
    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByRole('button', { name: 'Keep deadline' }));

    await inCell(canvasElement, 'unsorted', 'tsktaxdocs00000');
    await until(() => dialog(canvasElement) === null, 'dialog has not closed');
    const card = findCard(canvasElement, 'tsktaxdocs00000');
    expect(card.querySelector('.c-kanban-card__deadline')).toBeInTheDocument();
    expect(card.querySelector('.c-matrix-card__flag--urgent')).toBeInTheDocument();
  }
};

// EM15: "Remove deadline" on the way into Unsorted: back to undecided with no deadline at all (so it is
// not marked urgent in the tray either).
export const IntoUnsortedRemovingTheDeadline: Story = {
  play: async ({ canvasElement }) => {
    await inCell(canvasElement, 'do', 'tsktaxdocs00000');
    await drag(canvasElement, 'tsktaxdocs00000', 'unsorted');

    await dialogOpen(canvasElement);
    fireEvent.click(body(canvasElement).getByRole('button', { name: 'Remove deadline' }));

    await inCell(canvasElement, 'unsorted', 'tsktaxdocs00000');
    await until(() => dialog(canvasElement) === null, 'dialog has not closed');
    const card = findCard(canvasElement, 'tsktaxdocs00000');
    expect(card.querySelector('.c-kanban-card__deadline')).toBeNull();
    expect(card.querySelector('.c-matrix-card__flag--urgent')).toBeNull();
  }
};

// §2.4 "within a quadrant": reorders with the existing `reorderItems` (one `order` update).
export const ReorderWithinAQuadrant: Story = {
  play: async ({ canvasElement }) => {
    const ids = () =>
      Array.from(
        cellOf(canvasElement, 'schedule').querySelectorAll('[data-testid^="kanban-card-"]')
      ).map(element => element.getAttribute('data-testid')!.replace('kanban-card-', ''));

    await until(() => ids().length >= 2, 'schedule has fewer than two cards');
    const [first, second] = ids();

    await startDrag(findCard(canvasElement, first));
    const secondCard = findCard(canvasElement, second);
    const rect = secondCard.getBoundingClientRect();
    fireEvent.mouseMove(document, { clientX: rect.x + 10, clientY: rect.y + rect.height - 2 });
    await until(
      () => /translate3d\((?!0px, 0px)/.test(secondCard.style.transform),
      'the neighbour has not moved out of the way yet'
    );
    fireEvent.mouseUp(document);

    await until(
      () => ids().indexOf(first) > ids().indexOf(second),
      'the order has not changed yet'
    );
    expect(dialog(canvasElement)).toBeNull();
  }
};

// EM12: matrix cards are also ordinary drag sources for the sidebar's targets (`resolveDrop`).
export const MatrixCardDroppedOnASidebarList: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await inCell(canvasElement, 'unsorted', 'tskreplysarah00');

    const someday = canvas
      .getByText('Someday', { selector: '.c-sidebar-nav__text' })
      .closest('.c-sidebar-nav__item') as HTMLElement;
    await startDrag(findCard(canvasElement, 'tskreplysarah00'));
    await dropOn(someday);
    // dnd-kit swallows clicks for a moment after a drag ends.
    await sleep(150);

    // It moved out of the Inbox and into Someday: check through the schedule chips.
    const schedule = within(canvas.getByRole('radiogroup', { name: 'Schedule' }));
    await userEvent.click(schedule.getByRole('radio', { name: 'Inbox' }));
    await until(
      () => canvasElement.querySelector('[data-testid="kanban-card-tskreplysarah00"]') === null,
      'still in the Inbox'
    );

    await userEvent.click(schedule.getByRole('radio', { name: 'Someday' }));
    await until(
      () => canvasElement.querySelector('[data-testid="kanban-card-tskreplysarah00"]') !== null,
      'not in Someday yet'
    );
  }
};

// KB17/K5 carry over: a selected matrix card responds to the schedule letter keys. They move the
// schedule, not the importance.
export const SelectedMatrixCardRespondsToLetterKeys: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const schedule = within(canvas.getByRole('radiogroup', { name: 'Schedule' }));
    await userEvent.click(schedule.getByRole('radio', { name: 'Inbox' }));
    await until(
      () => canvasElement.querySelector('[data-testid="kanban-card-tskreplysarah00"]') !== null,
      'Inbox card not shown'
    );

    const card = findCard(canvasElement, 'tskreplysarah00');
    fireEvent.mouseDown(card);
    await until(() => card.classList.contains('is-selected'), 'card not selected');

    await userEvent.keyboard('a');
    await until(
      () => canvasElement.querySelector('[data-testid="kanban-card-tskreplysarah00"]') === null,
      'still in the Inbox'
    );

    // Same importance as before (undecided), now under Anytime.
    await userEvent.click(schedule.getByRole('radio', { name: 'Anytime' }));
    await until(() => hasCard(canvasElement, 'unsorted', 'tskreplysarah00'), 'not in the tray');
  }
};
