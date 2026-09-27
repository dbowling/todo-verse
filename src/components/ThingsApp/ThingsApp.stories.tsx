import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { sampleData, sampleProject } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ThingsApp } from './ThingsApp';

const meta: Meta<typeof ThingsApp> = {
  title: 'App/ThingsApp',
  component: ThingsApp,
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ThingsApp>;

export const Inbox: Story = {};

export const Today: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  }
};

export const Upcoming: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'upcoming' } satisfies ThingsStoryParameters
  }
};

export const Anytime: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'anytime' } satisfies ThingsStoryParameters
  }
};

export const Someday: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'someday' } satisfies ThingsStoryParameters
  }
};

export const Logbook: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'logbook' } satisfies ThingsStoryParameters
  }
};

export const Trash: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'trash' } satisfies ThingsStoryParameters
  }
};

export const Project: Story = {
  parameters: {
    things: {
      initialData: sampleData,
      initialView: { project: sampleProject.id }
    } satisfies ThingsStoryParameters
  }
};

// Regression check for the bug where `useWaysOfWorking` (via `useFlagsControl`) threw
// "useFlagsControl must be used within a <FlagsRoot>" in Storybook — `.storybook/preview.tsx`'s flags
// decorator now supplies a `FlagsControlContext` of its own (see its `makeFlagsControlContextValue`).
// Opening Settings and reaching "Ways of working" is enough to exercise that hook; in Storybook
// `useSyncStatus()` is null (no `SyncContext`), so it renders the "needs an account" message rather than
// any flag cards (FEATURE_FLAGS.md §6, `useWaysOfWorking.ts`'s `unavailable`).
export const SettingsWaysOfWorking: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    const settingsButton = await canvas.findByRole('button', { name: 'Settings' });
    settingsButton.click();

    expect(
      await body.findByText(
        'Ways of working needs an account. Sign in to customize how Toverse works.'
      )
    ).toBeInTheDocument();
  }
};

// MOBILE_SPEC.md §6 ("ThingsApp"): `Mobile*` variants for Today, Anytime, Project and Upcoming.
export const MobileToday: Story = {
  globals: { viewport: { value: 'iphone16' } },
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  }
};

export const MobileAnytime: Story = {
  globals: { viewport: { value: 'iphone16' } },
  parameters: {
    things: { initialData: sampleData, initialView: 'anytime' } satisfies ThingsStoryParameters
  }
};

export const MobileProject: Story = {
  globals: { viewport: { value: 'iphone16' } },
  parameters: {
    things: {
      initialData: sampleData,
      initialView: { project: sampleProject.id }
    } satisfies ThingsStoryParameters
  }
};

export const MobileUpcoming: Story = {
  globals: { viewport: { value: 'iphone16' } },
  parameters: {
    things: { initialData: sampleData, initialView: 'upcoming' } satisfies ThingsStoryParameters
  }
};

// K1/K2 (VIEWS_SPEC.md §1.6): the switcher and the board, together, in the real app shell -- not just in
// isolation (`Components/ViewSwitcher`, `Components/KanbanBoard`). `view.kanban` is opt-in and off by
// default (FEATURE_FLAGS.md §2), and pinned here via `parameters.flags` rather than the toolbar: the
// toolbar's per-flag control is addressable in the Storybook UI, but not by a flag key containing a dot
// through the URL the way `globals.viewport` is above, so a linked-to story needs the flag pinned in code
// instead. The board itself starts in List mode (`ViewModeProvider`'s default) -- there's no
// `things`-shaped parameter to start it in Board mode instead, so the play function clicks the switcher
// to get there, the same way a person would.
export const TodayBoard: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters,
    flags: { 'view.kanban': true }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const boardOption = await canvas.findByRole('radio', { name: 'Board' });
    await userEvent.click(boardOption);
    await waitFor(() => expect(canvas.getByTestId('kanban-column-today')).toBeInTheDocument());
  }
};

export const MobileTodayBoard: Story = {
  ...TodayBoard,
  globals: { viewport: { value: 'iphone16' } }
};
