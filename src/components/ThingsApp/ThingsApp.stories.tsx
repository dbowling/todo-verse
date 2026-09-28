import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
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
