import type { Meta, StoryObj } from '@storybook/react-vite';
import { addDays } from 'date-fns';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import type { ThingsData } from '../../models/types';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { tap } from '../../test/touch';
import { MockImportanceProvider } from '../EisenhowerMatrix';
import { ViewOutlet } from '../Views';
import { AppContainer } from './AppContainer';

// E1 (VIEWS_SPEC.md §2.5): commitments through the real app shell — the badge, Commit / Uncommit in the task
// editor, the project header's "more" menu and the actions bar, the deadline picker a commit without a
// deadline opens first, and committed-first sorting in Today. `item.commitments` is opt-in and off by
// default, so stories pin it with `parameters.flags`. Commitment state is the mock importance context
// (EM13): it is seeded from `sampleImportance` (`tsktaxdocs00000` is committed and overdue).
//
// Today, in this data: `tskreplysarah00` (due in two days, undecided), `tskstandup00000` (no deadline,
// important) and `tsktaxdocs00000` (committed, overdue). Sarah's has a deadline, so committing is
// immediate; the stand-up has none, so committing asks for one.

const REPLY = 'tskreplysarah00';
const STANDUP = 'tskstandup00000';
const TAX = 'tsktaxdocs00000';
const WEBSITE = 'prjwebsite00000';
const JAPAN = 'prjjapantrip000';

const data: ThingsData = {
  ...sampleData,
  tasks: sampleData.tasks.map(task =>
    task.id === REPLY
      ? { ...task, when: 'today', isInbox: false, deadline: addDays(new Date(), 2) }
      : task
  )
};

const meta: Meta<typeof AppContainer> = {
  title: 'Components/AppContainer/Commitments',
  component: AppContainer,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    things: { initialData: data, initialView: 'today' } satisfies ThingsStoryParameters,
    flags: { 'item.commitments': true }
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

export default meta;

type Story = StoryObj<typeof AppContainer>;

const compact = { globals: { viewport: { value: 'iphone16' } } };

const body = () => within(document.body);

async function until(check: () => boolean, message: string) {
  await waitFor(() => {
    if (!check()) {
      throw new Error(message);
    }
  });
}

const row = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`.js-item[data-item-id="${id}"]`);

const badgeIn = (root: HTMLElement, id: string) =>
  row(root, id)?.querySelector('[data-testid="committed-badge"]') ?? null;

const rowHasDeadline = (root: HTMLElement, id: string) =>
  row(root, id)?.querySelector('.c-item__deadline') != null;

const uncommitPrompt = () => document.querySelector('[data-testid="uncommit-prompt"]');

async function promptOpen() {
  await until(() => uncommitPrompt() !== null, 'no uncommit prompt');
}

async function promptClosed() {
  await until(() => uncommitPrompt() === null, 'uncommit prompt still open');
}

const promptButton = (name: string) => body().getByRole('button', { name });

const itemIds = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>('.js-item')).map(el => el.dataset.itemId);

async function openEditor(root: HTMLElement, id: string, touch = false) {
  const target = row(root, id)!;
  if (touch) {
    tap(target);
  } else {
    fireEvent.doubleClick(target);
  }
  await until(() => row(root, id)?.querySelector('.c-item-form') != null, 'editor did not open');
  return row(root, id)!;
}

async function closeEditor(root: HTMLElement, id: string) {
  fireEvent.click(row(root, id)!.querySelector('[data-test-task-form-done]')!);
  await until(() => row(root, id)?.querySelector('.c-item-form') == null, 'editor did not close');
}

function pickToday() {
  const day = document.querySelector<HTMLElement>('.ember-power-calendar-day--today');
  if (!day) {
    throw new Error('the calendar has no today');
  }
  fireEvent.click(day);
}

async function pickerOpen() {
  await until(() => document.querySelector('.ember-power-calendar') !== null, 'no picker');
}

// --- Badge and sorting -----------------------------------------------------------------------------

export const BadgeOnARow: Story = {
  play: async ({ canvasElement }) => {
    const badge = badgeIn(canvasElement, TAX);
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveAccessibleName(/^Committed, due /);
    expect(badgeIn(canvasElement, STANDUP)).toBeNull();
  }
};

export const BadgeOnARowMobile: Story = {
  ...compact,
  play: BadgeOnARow.play
};

// EM5: committed items come first in Today, then the usual order.
export const TodayListsCommittedFirst: Story = {
  play: async ({ canvasElement }) => {
    const ids = itemIds(canvasElement);
    // Usual order is reply (`a0`), stand-up (`a2`), tax (`a3`); tax is committed, so it leads.
    expect(ids.slice(0, 3)).toEqual([TAX, REPLY, STANDUP]);
  }
};

export const TodayListsCommittedFirstMobile: Story = {
  ...compact,
  play: TodayListsCommittedFirst.play
};

// Flag off: no badge, no Commit in the editor, and the usual order (stand-up `a2` before tax `a3`).
export const FlagOff: Story = {
  parameters: { flags: { 'item.commitments': false } },
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('[data-testid="committed-badge"]')).toBeNull();
    const ids = itemIds(canvasElement);
    expect(ids.indexOf(STANDUP)).toBeLessThan(ids.indexOf(TAX));

    await openEditor(canvasElement, TAX);
    const form = row(canvasElement, TAX)!;
    expect(within(form).queryByRole('button', { name: 'Commit' })).toBeNull();
    expect(within(form).queryByRole('button', { name: 'Uncommit' })).toBeNull();
    await closeEditor(canvasElement, TAX);
  }
};

// --- Task editor -----------------------------------------------------------------------------------

export const CommitATaskWithADeadline: Story = {
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, REPLY);
    await userEvent.click(within(form).getByRole('button', { name: 'Commit' }));
    await until(
      () => within(form).queryByRole('button', { name: 'Uncommit' }) !== null,
      'not committed'
    );
    // It already had a deadline: no picker.
    expect(document.querySelector('.ember-power-calendar')).toBeNull();

    await closeEditor(canvasElement, REPLY);
    await until(() => badgeIn(canvasElement, REPLY) !== null, 'no badge');
    // Both commitments lead Today, in the usual order (reply `a0`, tax `a3`), ahead of the stand-up.
    expect(itemIds(canvasElement).slice(0, 3)).toEqual([REPLY, TAX, STANDUP]);
  }
};

// §2.5: committing without a deadline opens the deadline picker first; confirming sets it and commits.
export const CommitATaskWithoutADeadlineConfirm: Story = {
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, STANDUP);
    await userEvent.click(within(form).getByRole('button', { name: 'Commit' }));

    await pickerOpen();
    // A commitment needs a deadline, so there is no way to clear one here.
    expect(body().queryByText('Remove deadline')).toBeNull();
    pickToday();

    await until(
      () => within(form).queryByRole('button', { name: 'Uncommit' }) !== null,
      'not committed'
    );
    await closeEditor(canvasElement, STANDUP);
    await until(() => badgeIn(canvasElement, STANDUP) !== null, 'no badge');
    expect(badgeIn(canvasElement, STANDUP)).toHaveAccessibleName(/^Committed, due /);
  }
};

export const CommitATaskWithoutADeadlineConfirmMobile: Story = {
  ...compact,
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, STANDUP, true);
    tap(within(form).getByRole('button', { name: 'Commit' }));

    await pickerOpen();
    pickToday();

    await until(
      () => within(form).queryByRole('button', { name: 'Uncommit' }) !== null,
      'not committed'
    );
    await closeEditor(canvasElement, STANDUP);
    await until(() => badgeIn(canvasElement, STANDUP) !== null, 'no badge');
  }
};

// Cancelling the picker leaves the to-do uncommitted (and without a deadline).
export const CommitATaskWithoutADeadlineCancel: Story = {
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, STANDUP);
    await userEvent.click(within(form).getByRole('button', { name: 'Commit' }));

    await pickerOpen();
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    await until(
      () => document.querySelector('.ember-power-calendar') === null,
      'picker still open'
    );

    expect(within(form).getByRole('button', { name: 'Commit' })).toBeInTheDocument();
    expect(within(form).queryByRole('button', { name: 'Uncommit' })).toBeNull();
    await closeEditor(canvasElement, STANDUP);
    expect(badgeIn(canvasElement, STANDUP)).toBeNull();
  }
};

// EM15: uncommitting asks once — "Keep deadline" (the default, focused), "Remove deadline" or Cancel.
export const UncommitATask: Story = {
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, TAX);
    await userEvent.click(within(form).getByRole('button', { name: 'Uncommit' }));
    await promptOpen();
    expect(
      body().getByText("Uncommit 'Submit tax documents'. Also remove its deadline?")
    ).toBeInTheDocument();
    await until(
      () => document.activeElement === promptButton('Keep deadline'),
      'Keep deadline is not focused'
    );
    await userEvent.click(promptButton('Keep deadline'));
    await until(
      () => within(form).queryByRole('button', { name: 'Commit' }) !== null,
      'still committed'
    );

    await closeEditor(canvasElement, TAX);
    expect(badgeIn(canvasElement, TAX)).toBeNull();
    expect(rowHasDeadline(canvasElement, TAX)).toBe(true);
    // No longer sorted first: the stand-up (`a2`) comes before it (`a3`) again.
    const ids = itemIds(canvasElement);
    expect(ids.indexOf(STANDUP)).toBeLessThan(ids.indexOf(TAX));
  }
};

export const UncommitATaskRemovingTheDeadline: Story = {
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, TAX);
    await userEvent.click(within(form).getByRole('button', { name: 'Uncommit' }));
    await promptOpen();
    await userEvent.click(promptButton('Remove deadline'));
    await until(
      () => within(form).queryByRole('button', { name: 'Commit' }) !== null,
      'still committed'
    );

    await closeEditor(canvasElement, TAX);
    expect(badgeIn(canvasElement, TAX)).toBeNull();
    expect(rowHasDeadline(canvasElement, TAX)).toBe(false);
  }
};

export const UncommitATaskCancel: Story = {
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, TAX);
    await userEvent.click(within(form).getByRole('button', { name: 'Uncommit' }));
    await promptOpen();
    await userEvent.click(promptButton('Cancel'));
    await promptClosed();

    expect(within(form).getByRole('button', { name: 'Uncommit' })).toBeInTheDocument();
    await closeEditor(canvasElement, TAX);
    expect(badgeIn(canvasElement, TAX)).not.toBeNull();
    expect(rowHasDeadline(canvasElement, TAX)).toBe(true);
  }
};

export const UncommitATaskMobile: Story = {
  ...compact,
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, TAX, true);
    tap(within(form).getByRole('button', { name: 'Uncommit' }));
    await promptOpen();
    tap(promptButton('Keep deadline'));
    await until(
      () => within(form).queryByRole('button', { name: 'Commit' }) !== null,
      'still committed'
    );
    await closeEditor(canvasElement, TAX);
    expect(badgeIn(canvasElement, TAX)).toBeNull();
    expect(rowHasDeadline(canvasElement, TAX)).toBe(true);
  }
};

export const UncommitATaskRemovingTheDeadlineMobile: Story = {
  ...compact,
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, TAX, true);
    tap(within(form).getByRole('button', { name: 'Uncommit' }));
    await promptOpen();
    tap(promptButton('Remove deadline'));
    await until(
      () => within(form).queryByRole('button', { name: 'Commit' }) !== null,
      'still committed'
    );
    await closeEditor(canvasElement, TAX);
    expect(rowHasDeadline(canvasElement, TAX)).toBe(false);
  }
};

export const UncommitATaskCancelMobile: Story = {
  ...compact,
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, TAX, true);
    tap(within(form).getByRole('button', { name: 'Uncommit' }));
    await promptOpen();
    tap(promptButton('Cancel'));
    await promptClosed();
    expect(within(form).getByRole('button', { name: 'Uncommit' })).toBeInTheDocument();
  }
};

// §2.2: a committed to-do without a deadline (a concurrent edit cleared it) shows no badge, and its editor
// says how to fix it.
export const CommittedWithoutADeadlineWarns: Story = {
  render: () => (
    <MockImportanceProvider initial={{ [STANDUP]: 'committed' }}>
      <AppContainer>
        <ViewOutlet />
      </AppContainer>
    </MockImportanceProvider>
  ),
  play: async ({ canvasElement }) => {
    expect(badgeIn(canvasElement, STANDUP)).toBeNull();

    const form = await openEditor(canvasElement, STANDUP);
    expect(within(form).getByTestId('commitment-note')).toHaveTextContent(
      'Committed without a deadline: set one or uncommit'
    );
    // Uncommitting clears the note (no deadline to keep or remove, so no question either, EM15).
    await userEvent.click(within(form).getByRole('button', { name: 'Uncommit' }));
    await until(() => within(form).queryByTestId('commitment-note') === null, 'note still shown');
    await closeEditor(canvasElement, STANDUP);
  }
};

export const CommittedWithoutADeadlineWarnsMobile: Story = {
  ...compact,
  render: CommittedWithoutADeadlineWarns.render,
  play: async ({ canvasElement }) => {
    const form = await openEditor(canvasElement, STANDUP, true);
    expect(within(form).getByTestId('commitment-note')).toBeInTheDocument();
    await closeEditor(canvasElement, STANDUP);
  }
};

// --- Actions bar -----------------------------------------------------------------------------------

async function openMoreMenu(root: HTMLElement) {
  const trigger = root.querySelector<HTMLElement>('.c-actions-bar .c-dropdown__trigger');
  if (!trigger) {
    throw new Error('no actions bar');
  }
  fireEvent.click(trigger);
}

export const CommitFromTheActionsBar: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, REPLY)!);
    await until(() => canvasElement.querySelector('.c-actions-bar') !== null, 'no actions bar');
    await openMoreMenu(canvasElement);
    fireEvent.click(await body().findByText('Commit'));

    await until(() => badgeIn(canvasElement, REPLY) !== null, 'no badge');
  }
};

async function chooseUncommitFromTheBar(root: HTMLElement) {
  await userEvent.click(row(root, TAX)!);
  await until(() => root.querySelector('.c-actions-bar') !== null, 'no actions bar');
  await openMoreMenu(root);
  expect(body().queryByText('Commit')).toBeNull();
  fireEvent.click(await body().findByText('Uncommit'));
  await promptOpen();
}

export const UncommitFromTheActionsBar: Story = {
  play: async ({ canvasElement }) => {
    await chooseUncommitFromTheBar(canvasElement);
    fireEvent.click(promptButton('Keep deadline'));

    await until(() => badgeIn(canvasElement, TAX) === null, 'badge still shown');
    expect(rowHasDeadline(canvasElement, TAX)).toBe(true);
  }
};

export const UncommitFromTheActionsBarRemovingTheDeadline: Story = {
  play: async ({ canvasElement }) => {
    await chooseUncommitFromTheBar(canvasElement);
    fireEvent.click(promptButton('Remove deadline'));

    await until(() => badgeIn(canvasElement, TAX) === null, 'badge still shown');
    expect(rowHasDeadline(canvasElement, TAX)).toBe(false);
  }
};

export const UncommitFromTheActionsBarCancel: Story = {
  play: async ({ canvasElement }) => {
    await chooseUncommitFromTheBar(canvasElement);
    fireEvent.click(promptButton('Cancel'));
    await promptClosed();

    expect(badgeIn(canvasElement, TAX)).not.toBeNull();
    expect(rowHasDeadline(canvasElement, TAX)).toBe(true);
  }
};

export const UncommitFromTheActionsBarMobile: Story = {
  ...compact,
  play: async ({ canvasElement }) => {
    await chooseUncommitFromTheBar(canvasElement);
    tap(promptButton('Remove deadline'));

    await until(() => badgeIn(canvasElement, TAX) === null, 'badge still shown');
    expect(rowHasDeadline(canvasElement, TAX)).toBe(false);
  }
};

// The stand-up has no deadline: the bar's Commit asks for one; cancelling commits nothing.
export const CommitFromTheActionsBarWithoutADeadline: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, STANDUP)!);
    await until(() => canvasElement.querySelector('.c-actions-bar') !== null, 'no actions bar');
    await openMoreMenu(canvasElement);
    fireEvent.click(await body().findByText('Commit'));

    await until(
      () => body().queryByTestId('commit-deadline-prompt') !== null,
      'no deadline prompt'
    );
    // Cancel: closing the dialog commits nothing.
    fireEvent.click(body().getByRole('button', { name: 'Close' }));
    await until(() => body().queryByTestId('commit-deadline-prompt') === null, 'dialog still open');
    expect(badgeIn(canvasElement, STANDUP)).toBeNull();

    // Again, and confirm.
    await openMoreMenu(canvasElement);
    fireEvent.click(await body().findByText('Commit'));
    await until(
      () => body().queryByTestId('commit-deadline-prompt') !== null,
      'no deadline prompt'
    );
    pickToday();
    await until(() => badgeIn(canvasElement, STANDUP) !== null, 'no badge');
  }
};

// --- Project header --------------------------------------------------------------------------------

const projectView = (id: string) =>
  ({ things: { initialData: data, initialView: { project: id } } }) satisfies {
    things: ThingsStoryParameters;
  };

const headerBadge = (root: HTMLElement) =>
  root.querySelector('.c-item-form [data-testid="committed-badge"]');

async function openProjectMenu(root: HTMLElement) {
  const trigger = root.querySelector<HTMLElement>('.c-item-form__dropdown-trigger');
  if (!trigger) {
    throw new Error('no project menu');
  }
  fireEvent.click(trigger);
}

export const BadgeInTheProjectHeader: Story = {
  parameters: projectView(WEBSITE),
  render: () => (
    <MockImportanceProvider initial={{ [WEBSITE]: 'committed' }}>
      <AppContainer>
        <ViewOutlet />
      </AppContainer>
    </MockImportanceProvider>
  ),
  play: async ({ canvasElement }) => {
    await until(() => headerBadge(canvasElement) !== null, 'no header badge');
    expect(headerBadge(canvasElement)).toHaveAccessibleName(/^Committed, due /);
  }
};

export const BadgeInTheProjectHeaderMobile: Story = {
  ...BadgeInTheProjectHeader,
  ...compact
};

export const CommitAProjectWithADeadline: Story = {
  parameters: projectView(WEBSITE),
  play: async ({ canvasElement }) => {
    expect(headerBadge(canvasElement)).toBeNull();
    await openProjectMenu(canvasElement);
    fireEvent.click(await body().findByText('Commit'));
    await until(() => headerBadge(canvasElement) !== null, 'no header badge');

    // And back (EM15: asks first; keeping the deadline is the default).
    await openProjectMenu(canvasElement);
    fireEvent.click(await body().findByText('Uncommit'));
    await promptOpen();
    fireEvent.click(promptButton('Keep deadline'));
    await until(() => headerBadge(canvasElement) === null, 'badge still shown');
    expect(canvasElement.querySelector('.c-item-form__deadline')).not.toBeNull();
  }
};

const committedWebsite: Story['render'] = () => (
  <MockImportanceProvider initial={{ [WEBSITE]: 'committed' }}>
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  </MockImportanceProvider>
);

async function chooseUncommitFromTheHeader(root: HTMLElement) {
  await until(() => headerBadge(root) !== null, 'no header badge');
  await openProjectMenu(root);
  fireEvent.click(await body().findByText('Uncommit'));
  await promptOpen();
}

export const UncommitAProjectRemovingTheDeadline: Story = {
  parameters: projectView(WEBSITE),
  render: committedWebsite,
  play: async ({ canvasElement }) => {
    await chooseUncommitFromTheHeader(canvasElement);
    expect(
      body().getByText("Uncommit 'Website Redesign'. Also remove its deadline?")
    ).toBeInTheDocument();
    fireEvent.click(promptButton('Remove deadline'));

    await until(() => headerBadge(canvasElement) === null, 'badge still shown');
    await until(
      () => canvasElement.querySelector('.c-item-form__deadline') === null,
      'deadline still shown'
    );
  }
};

export const UncommitAProjectRemovingTheDeadlineMobile: Story = {
  ...UncommitAProjectRemovingTheDeadline,
  ...compact
};

export const UncommitAProjectCancel: Story = {
  parameters: projectView(WEBSITE),
  render: committedWebsite,
  play: async ({ canvasElement }) => {
    await chooseUncommitFromTheHeader(canvasElement);
    fireEvent.click(promptButton('Cancel'));
    await promptClosed();

    expect(headerBadge(canvasElement)).not.toBeNull();
    expect(canvasElement.querySelector('.c-item-form__deadline')).not.toBeNull();
  }
};

// The Japan trip project has no deadline: Commit opens the deadline menu, and picking a day commits.
export const CommitAProjectWithoutADeadline: Story = {
  parameters: projectView(JAPAN),
  play: async ({ canvasElement }) => {
    await openProjectMenu(canvasElement);
    fireEvent.click(await body().findByText('Commit'));
    await pickerOpen();
    expect(body().queryByText('Remove deadline')).toBeNull();
    pickToday();

    await until(() => headerBadge(canvasElement) !== null, 'no header badge');
  }
};

export const CommitAProjectWithoutADeadlineMobile: Story = {
  ...compact,
  parameters: projectView(JAPAN),
  play: CommitAProjectWithoutADeadline.play
};

export const CommitAProjectWithoutADeadlineCancel: Story = {
  parameters: projectView(JAPAN),
  play: async ({ canvasElement }) => {
    await openProjectMenu(canvasElement);
    fireEvent.click(await body().findByText('Commit'));
    await pickerOpen();
    // Close the menu without picking a day.
    fireEvent.mouseDown(document.body);
    await until(() => document.querySelector('.ember-power-calendar') === null, 'menu still open');
    expect(headerBadge(canvasElement)).toBeNull();
    expect(canvasElement.querySelector('[data-testid="commitment-note"]')).toBeNull();
  }
};

export const CommittedProjectWithoutADeadlineWarns: Story = {
  parameters: projectView(JAPAN),
  render: () => (
    <MockImportanceProvider initial={{ [JAPAN]: 'committed' }}>
      <AppContainer>
        <ViewOutlet />
      </AppContainer>
    </MockImportanceProvider>
  ),
  play: async ({ canvasElement }) => {
    expect(headerBadge(canvasElement)).toBeNull();
    expect(within(canvasElement).getByTestId('commitment-note')).toHaveTextContent(
      'Committed without a deadline: set one or uncommit'
    );
  }
};
