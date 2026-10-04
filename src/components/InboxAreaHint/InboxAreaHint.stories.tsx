import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { AREA_PERSONAL_ID, AREA_WORK_ID, sampleData, withAreas } from '../../fixtures/sampleData';
import { UNTAGGED_INBOX_IDS, withUntaggedInbox } from '../../fixtures/areaViewData';
import type { ThingsData } from '../../models/types';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { tap } from '../../test/touch';
import { ThingsApp } from '../ThingsApp';

// AF6 (AREAS_AND_OKRS.md §3.4, AO21): the focused Inbox's "N to-dos without an area" hint with its Assign area
// action, and the hidden chip of the focused area, through the real app shell and store (Focus needs
// `FocusProvider`, selection needs the list). `area.focus` is pinned on. No Ember original.
//
// `withAreas(sampleData)`: the Inbox holds "Reply to Sarah's email" (Work) and "Buy Mom's birthday gift"
// (Personal). `withUntaggedInbox` adds two to-dos with no area, hidden by a focused Inbox (AO6).

const untaggedData = withUntaggedInbox(withAreas(sampleData));

const meta: Meta<typeof ThingsApp> = {
  title: 'Components/InboxAreaHint',
  component: ThingsApp,
  args: { initialFocus: AREA_WORK_ID },
  parameters: {
    layout: 'fullscreen',
    things: { initialData: untaggedData, initialView: 'inbox' } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  }
};

export default meta;

type Story = StoryObj<typeof ThingsApp>;

const compact = { globals: { viewport: { value: 'iphone16' } } };

const body = (canvasElement: HTMLElement) => within(canvasElement.ownerDocument.body);

const REPLY = "Reply to Sarah's email";
const DENTIST = 'Call the dentist';
const PASSPORT = 'Renew the passport';

const hintOf = (canvasElement: HTMLElement) =>
  within(canvasElement).findByTestId('inbox-area-hint');

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText(REPLY)).toBeInTheDocument();
    const hint = await hintOf(canvasElement);
    expect(
      within(hint).getByRole('button', { name: '2 to-dos without an area' })
    ).toBeInTheDocument();
    // Quiet until chosen: the to-dos and the action are not shown.
    expect(canvas.queryByText(DENTIST)).not.toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Assign area' })).not.toBeInTheDocument();
  }
};

export const SingleUntagged: Story = {
  parameters: {
    things: {
      initialData: {
        ...untaggedData,
        tasks: untaggedData.tasks.filter(task => task.id !== UNTAGGED_INBOX_IDS[1])
      },
      initialView: 'inbox'
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    const hint = await hintOf(canvasElement);
    expect(
      within(hint).getByRole('button', { name: '1 to-do without an area' })
    ).toBeInTheDocument();
  }
};

export const Revealed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const hint = await hintOf(canvasElement);
    await userEvent.click(within(hint).getByRole('button', { name: '2 to-dos without an area' }));

    // Shown below the line as ordinary rows; nothing is selected yet, so Assign area is disabled.
    expect(await canvas.findByText(DENTIST)).toBeInTheDocument();
    expect(canvas.getByText(PASSPORT)).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Assign area' })).toBeDisabled();

    // Choosing the line again hides them.
    await userEvent.click(within(hint).getByRole('button', { name: '2 to-dos without an area' }));
    await waitFor(() => expect(canvas.queryByText(DENTIST)).not.toBeInTheDocument());
  }
};

export const PickerOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const hint = await hintOf(canvasElement);
    await userEvent.click(within(hint).getByRole('button', { name: '2 to-dos without an area' }));
    await userEvent.click(await canvas.findByText(DENTIST));

    const assign = canvas.getByRole('button', { name: 'Assign area' });
    await waitFor(() => expect(assign).toBeEnabled());
    await userEvent.click(assign);

    // The focused area first, then the others in sidebar order.
    const listbox = await body(canvasElement).findByRole('listbox', { name: 'Assign area' });
    expect(
      within(listbox)
        .getAllByRole('option')
        .map(option => option.textContent)
    ).toEqual(['Work', 'Personal']);
  }
};

export const AssignOtherArea: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const hint = await hintOf(canvasElement);
    await userEvent.click(within(hint).getByRole('button', { name: '2 to-dos without an area' }));
    await userEvent.click(await canvas.findByText(DENTIST));
    const assign = canvas.getByRole('button', { name: 'Assign area' });
    await waitFor(() => expect(assign).toBeEnabled());
    await userEvent.click(assign);
    const listbox = await body(canvasElement).findByRole('listbox', { name: 'Assign area' });
    await userEvent.click(within(listbox).getByRole('option', { name: 'Personal' }));

    // Tagged Personal, so it left the hint but is not in the focused Work list either.
    expect(
      await within(await hintOf(canvasElement)).findByRole('button', {
        name: '1 to-do without an area'
      })
    ).toBeInTheDocument();
    await waitFor(() => expect(canvas.queryByText(DENTIST)).not.toBeInTheDocument());
    expect(canvas.getByText(PASSPORT)).toBeInTheDocument();
  }
};

export const AssignFocusedArea: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const hint = await hintOf(canvasElement);
    await userEvent.click(within(hint).getByRole('button', { name: '2 to-dos without an area' }));
    await userEvent.click(await canvas.findByText(DENTIST));
    const assign = canvas.getByRole('button', { name: 'Assign area' });
    await waitFor(() => expect(assign).toBeEnabled());
    await userEvent.click(assign);
    const listbox = await body(canvasElement).findByRole('listbox', { name: 'Assign area' });
    await userEvent.click(within(listbox).getByRole('option', { name: 'Work' }));

    // It joins the focused list above the hint.
    await waitFor(() => {
      const row = canvas.getByText(DENTIST);
      expect(hint.contains(row)).toBe(false);
    });
    expect(
      await within(await hintOf(canvasElement)).findByRole('button', {
        name: '1 to-do without an area'
      })
    ).toBeInTheDocument();
  }
};

export const NoUntagged: Story = {
  parameters: {
    things: {
      initialData: withAreas(sampleData),
      initialView: 'inbox'
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByText(REPLY)).toBeInTheDocument();
    expect(within(canvasElement).queryByTestId('inbox-area-hint')).not.toBeInTheDocument();
  }
};

export const FocusOnAll: Story = {
  args: { initialFocus: 'all' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // The Inbox already shows them, so there is no hint.
    expect(await canvas.findByText(DENTIST)).toBeInTheDocument();
    expect(canvas.queryByTestId('inbox-area-hint')).not.toBeInTheDocument();
  }
};

export const AssignOnCompact: Story = {
  ...compact,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const hint = await hintOf(canvasElement);
    tap(within(hint).getByRole('button', { name: '2 to-dos without an area' }));
    await canvas.findByText(DENTIST);

    // Selection mode is how a phone selects: Select, then tap the rows.
    tap(await canvas.findByText('Select'));
    await canvas.findByText('Select All');
    const rows = canvasElement.querySelectorAll<HTMLElement>('.js-item');
    tap(Array.from(rows).find(row => row.textContent?.includes(DENTIST))!);

    const assign = canvas.getByRole('button', { name: 'Assign area' });
    await waitFor(() => expect(assign).toBeEnabled());
    tap(assign);

    // A Sheet instead of a popover.
    const listbox = await body(canvasElement).findByRole('listbox', { name: 'Assign area' });
    expect(listbox.closest('.c-sheet')).not.toBeNull();
    tap(within(listbox).getByRole('option', { name: 'Personal' }));
    expect(
      await within(await hintOf(canvasElement)).findByRole('button', {
        name: '1 to-do without an area'
      })
    ).toBeInTheDocument();
  }
};

// --- Chips -----------------------------------------------------------------------------------------------

// "Reply to Sarah's email" carries both area tags, so a Work-focused Inbox shows only the Personal chip.
const bothAreas: ThingsData = {
  ...withAreas(sampleData),
  tasks: withAreas(sampleData).tasks.map(task =>
    task.name === REPLY ? { ...task, tagIds: [AREA_WORK_ID, AREA_PERSONAL_ID] } : task
  )
};

const chipStory: ThingsStoryParameters = { initialData: bothAreas, initialView: 'inbox' };

export const FocusedAreaChipHidden: Story = {
  parameters: { things: chipStory },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = (await canvas.findByText(REPLY)).closest<HTMLElement>('.js-item')!;
    const chips = Array.from(row.querySelectorAll('.c-item__tag')).map(chip => chip.textContent);
    expect(chips).toEqual(['Personal']);

    // The tags filter bar leaves the focused area's chip out too; the other area's chip stays.
    expect(
      canvasElement.querySelector(`[data-test-tags-filter-item="${AREA_WORK_ID}"]`)
    ).toBeNull();
    expect(
      canvasElement.querySelector(`[data-test-tags-filter-item="${AREA_PERSONAL_ID}"]`)
    ).not.toBeNull();
  }
};

export const FocusedAreaChipHiddenCompact: Story = {
  ...FocusedAreaChipHidden,
  ...compact
};

export const BoardCardChipHidden: Story = {
  parameters: {
    things: { initialData: bothAreas, initialView: 'board' } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true, 'view.kanban': true }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = (await canvas.findByText(REPLY)).closest<HTMLElement>(
      '[data-testid^="kanban-card-"]'
    )!;
    const chips = Array.from(card.querySelectorAll('.c-item__tag')).map(chip => chip.textContent);
    expect(chips).toEqual(['Personal']);
  }
};

export const ChipsUnchangedOnAll: Story = {
  args: { initialFocus: 'all' },
  parameters: { things: chipStory },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = (await canvas.findByText(REPLY)).closest<HTMLElement>('.js-item')!;
    const chips = Array.from(row.querySelectorAll('.c-item__tag')).map(chip => chip.textContent);
    expect(chips).toEqual(['Work', 'Personal']);
    expect(
      canvasElement.querySelector(`[data-test-tags-filter-item="${AREA_WORK_ID}"]`)
    ).not.toBeNull();
  }
};
