import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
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
// Opening Settings and switching to "Ways of working" is enough to exercise that hook; in Storybook
// `useSyncStatus()` is null (no `SyncContext`), so it renders the "needs an account" message rather than
// any flag cards (FEATURE_FLAGS.md §6, `useWaysOfWorking.ts`'s `unavailable`).
export const SettingsWaysOfWorking: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    const settingsButton = await canvas.findByRole('button', { name: 'Settings' });
    settingsButton.click();

    // Settings opens on General (PREFERENCES.md §3.1); go to Ways of working.
    (await body.findByRole('button', { name: 'Ways of working' })).click();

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

// K1 (VIEWS_SPEC.md §1.6, KB3): the board, in the real app shell -- not just in isolation
// (`Components/KanbanBoard`). `view.kanban` is opt-in and off by default (FEATURE_FLAGS.md §2), and
// pinned here via `parameters.flags` rather than the toolbar: the toolbar's per-flag control is
// addressable in the Storybook UI, but not by a flag key containing a dot through the URL the way
// `globals.viewport` is above, so a linked-to story needs the flag pinned in code instead. The board is
// its own sidebar item/view now (no switcher), so `initialView: 'board'` starts there directly.
export const Board: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'board' } satisfies ThingsStoryParameters,
    flags: { 'view.kanban': true }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByTestId('kanban-column-today')).toBeInTheDocument());

    // KB19 (VIEWS_SPEC.md §1.10): the board must never widen the app -- only `.c-kanban-board__scroller`
    // scrolls horizontally, the document itself never does.
    const scroller = canvasElement.querySelector('.c-kanban-board__scroller');
    await waitFor(() => expect(scroller).not.toBeNull());
    const doc = canvasElement.ownerDocument;
    const scrollingElement = doc.scrollingElement ?? doc.documentElement;
    await expect(scrollingElement.scrollWidth).toBeLessThanOrEqual(scrollingElement.clientWidth);
    await expect(scroller!.scrollWidth).toBeGreaterThan(scroller!.clientWidth);
  }
};

export const MobileBoard: Story = {
  ...Board,
  globals: { viewport: { value: 'iphone16' } }
};

// E2 (VIEWS_SPEC.md §2.6, EM11): the matrix, in the real app shell, reached from its own sidebar item.
// `view.eisenhower` is opt-in and off by default, so it is pinned here via `parameters.flags`.
export const Matrix: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'matrix' } satisfies ThingsStoryParameters,
    flags: { 'view.eisenhower': true }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByTestId('eisenhower-matrix')).toBeInTheDocument());

    // The matrix never widens the app.
    const doc = canvasElement.ownerDocument;
    const scrollingElement = doc.scrollingElement ?? doc.documentElement;
    await expect(scrollingElement.scrollWidth).toBeLessThanOrEqual(scrollingElement.clientWidth);
  }
};

export const MobileMatrix: Story = {
  ...Matrix,
  globals: { viewport: { value: 'iphone16' } }
};
