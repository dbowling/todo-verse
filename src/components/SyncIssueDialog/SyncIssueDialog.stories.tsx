import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData, sampleTask } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { SyncContext } from '../../sync/status';
import { createFakeSyncEngine } from '../../sync/test/fakeEngine';
import { makeQuarantineEntry, makeWireChange } from '../../sync/test/syncFixtures';
import { ModalHost } from '../../test/ModalHost';
import { SyncIssueDialog } from './SyncIssueDialog';

// SYNC_DESIGN.md §14.1 — the dialog `SyncIssueIndicator` opens. Rendered here directly inside a
// `ModalHost` (rather than through `openModal`) so the story shows the dialog's own content without also
// needing a click first — `SyncIssueIndicator.stories.tsx`'s `OpensDialog` story covers that path.

const twoEntries = [
  makeQuarantineEntry({
    unit: {
      seq: 10,
      createdAt: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
      actionType: 'UPDATE_TASK',
      changes: [
        makeWireChange('tasks', sampleTask.id, {
          name: 'Renamed while offline',
          deadline: '2026-10-05 12:00:00.000Z'
        })
      ],
      attempts: 3
    },
    error: {
      kind: 'permanent',
      status: 400,
      code: 'validation_not_unique',
      message: 'A task with this name already exists.',
      field: 'name'
    }
  }),
  makeQuarantineEntry({
    unit: {
      seq: 11,
      createdAt: new Date(Date.now() - 60 * 1000).toISOString(),
      actionType: 'SET_ITEMS_WHEN',
      changes: [makeWireChange('tasks', sampleTask.id, { upcomingAt: '2026-11-01 12:00:00.000Z' })],
      attempts: 1
    },
    error: { kind: 'auth', status: 401, message: 'Session expired — sign in again.' }
  })
];

function withFakeEngine(engine: ReturnType<typeof createFakeSyncEngine>) {
  return function Decorator(Story: () => ReactElement) {
    return (
      <SyncContext.Provider value={engine}>
        <ModalHost>
          <Story />
        </ModalHost>
      </SyncContext.Provider>
    );
  };
}

const meta: Meta<typeof SyncIssueDialog> = {
  title: 'Components/SyncIssueDialog',
  component: SyncIssueDialog,
  tags: ['autodocs'],
  args: {
    collection: 'tasks',
    id: sampleTask.id
  },
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: twoEntries }))],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof SyncIssueDialog>;

export const Default: Story = {};

export const Empty: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine())]
};

export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};

export const RetryCallsAction: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        quarantine: twoEntries,
        onRetryQuarantined: seq => {
          (window as unknown as { __retriedSeq?: number }).__retriedSeq = seq;
        }
      })
    )
  ],
  play: async ({ canvasElement }) => {
    const retryButton = within(canvasElement).getAllByText('Retry')[0];
    fireEvent.click(retryButton);
    await waitFor(() => {
      expect((window as unknown as { __retriedSeq?: number }).__retriedSeq).toBe(10);
    });
  }
};

// Discarding a quarantined entry drops the user's own edit for good, so it asks for confirmation first.
export const DiscardAsksForConfirmation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const discardButton = canvas.getAllByText('Discard')[0];
    fireEvent.click(discardButton);

    await waitFor(() => {
      expect(canvas.getByText(/can.t be undone/i)).toBeInTheDocument();
    });
    expect(canvas.queryByText('Yes, discard')).toBeInTheDocument();
  }
};

// This story renders `SyncIssueDialog` directly (standing in for the current `ModalDialog` body, as
// `AppContainer` would render it) rather than through an `openModal` call, so clicking "Open sync panel"
// here only proves the click opens a *second*, portaled dialog with the panel's content — the "replaces
// the dialog outright" half (only one `Modal` in `ModalContext` at a time) is what
// `SyncIssueIndicator.stories.tsx`'s flow exercises end to end via `ModalHost`.
export const OpenSyncPanelReplacesDialog: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const openPanelButton = canvas.getAllByText('Open sync panel')[0];
    fireEvent.click(openPanelButton);

    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => {
      expect(body.getByText('Waiting to upload (0)')).toBeInTheDocument();
    });
  }
};
