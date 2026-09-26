import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { SyncContext } from '../status';
import { createFakeSyncEngine } from '../test/fakeEngine';
import { makeRecentlyDeletedEntry } from '../test/syncFixtures';
import { RecentlyDeletedSection } from './RecentlyDeletedSection';

// SYNC_DESIGN.md §6.1/D14, B7.3 — no Ember original, new for Toverse. Unlike the panel's other sections,
// this one has no snapshot data to render synchronously (tombstones never enter `ThingsData`, §6): it
// fetches from `listRecentlyDeleted()` on mount, so every story's fake engine controls what that promise
// resolves to.

function withFakeEngine(engine: ReturnType<typeof createFakeSyncEngine>) {
  return function Decorator(Story: () => ReactElement) {
    return (
      <SyncContext.Provider value={engine}>
        <Story />
      </SyncContext.Provider>
    );
  };
}

const meta: Meta<typeof RecentlyDeletedSection> = {
  title: 'Sync/RecentlyDeletedSection',
  component: RecentlyDeletedSection,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof RecentlyDeletedSection>;

export const Empty: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine())],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('Nothing deleted in the last 24 hours.')).toBeInTheDocument();
    });
  }
};

const purgedTask = makeRecentlyDeletedEntry({
  collection: 'tasks',
  id: 'tsktaxdocs00000',
  name: 'Renew car registration',
  projectId: null
});

const purgedWithProject = makeRecentlyDeletedEntry({
  collection: 'tasks',
  id: 'tsktaxdocs00001',
  name: 'Buy stamps',
  projectId: 'prj000000000001'
});

const deletedTag = makeRecentlyDeletedEntry({
  collection: 'tags',
  id: 'tag000000000001',
  name: 'Errands'
});

export const WithEntries: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({ recentlyDeleted: [purgedTask, purgedWithProject, deletedTag] })
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('Recently deleted (3)')).toBeInTheDocument();
    });
    expect(canvas.getByText('Renew car registration')).toBeInTheDocument();
    expect(canvas.getByText('purged with its project')).toBeInTheDocument();
  }
};

export const UndoRemovesTheEntry: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ recentlyDeleted: [purgedTask] }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('Renew car registration')).toBeInTheDocument();
    });
    fireEvent.click(canvas.getByText('Undo'));
    await waitFor(() => {
      expect(canvas.getByText('Recently deleted (0)')).toBeInTheDocument();
    });
  }
};

// `undoDelete` never resolves, so the "Undoing…" state is observable deterministically.
export const UndoInProgress: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({ recentlyDeleted: [purgedTask], undoDeleteNeverResolves: true })
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('Renew car registration')).toBeInTheDocument();
    });
    fireEvent.click(canvas.getByText('Undo'));
    await waitFor(() => {
      expect(canvas.getByText('Undoing…')).toBeInTheDocument();
    });
    expect(canvas.getByText('Undoing…')).toBeDisabled();
  }
};

export const FailedUndo: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        recentlyDeleted: [deletedTag],
        undoDeleteError: 'A tag with this name already exists.'
      })
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText('Errands')).toBeInTheDocument();
    });
    fireEvent.click(canvas.getByText('Undo'));
    await waitFor(() => {
      expect(
        canvas.getByText(/Could not undo: A tag with this name already exists\./)
      ).toBeInTheDocument();
    });
    // The entry stays in the list — nothing was actually undone.
    expect(canvas.getByText('Errands')).toBeInTheDocument();
  }
};

// MOBILE_SPEC.md §6 / CONVERSION_SPEC.md: mobile variant.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  decorators: [withFakeEngine(createFakeSyncEngine({ recentlyDeleted: [purgedTask, deletedTag] }))]
};
