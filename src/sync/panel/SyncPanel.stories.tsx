import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData, sampleTask } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { SyncContext } from '../status';
import { createFakeSyncEngine } from '../test/fakeEngine';
import {
  makeLogEntries,
  makeOutboxUnit,
  makeQuarantineEntry,
  makeRecentlyDeletedEntry,
  makeRecoverySlot,
  makeWireChange
} from '../test/syncFixtures';
import { SyncPanel } from './SyncPanel';
import { EMPTY_USER_SETTINGS } from '../../models/preferences';

// The minimal sync panel (SYNC_DESIGN.md §14/§15, B5b step 7) — Status, Waiting to upload, Quarantined.
// B7 adds Recovery/Recently deleted/Log. No Ember original; new for Toverse.

function withFakeEngine(engine: ReturnType<typeof createFakeSyncEngine>) {
  return function Decorator(Story: () => ReactElement) {
    return (
      <SyncContext.Provider value={engine}>
        <Story />
      </SyncContext.Provider>
    );
  };
}

const meta: Meta<typeof SyncPanel> = {
  title: 'Sync/SyncPanel',
  component: SyncPanel,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof SyncPanel>;

export const Default: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({ status: { phase: 'idle', lastSyncedAt: new Date().toISOString() } })
    )
  ]
};

const pendingUnit = makeOutboxUnit({
  seq: 20,
  actionType: 'UPDATE_TASK',
  changes: [makeWireChange('tasks', sampleTask.id, { name: 'Buy groceries' })],
  attempts: 0
});

export const Pending: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        status: { phase: 'flushing' },
        outbox: [pendingUnit],
        inFlightSeqs: [pendingUnit.seq]
      })
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Waiting to upload (1)')).toBeInTheDocument();
    expect(canvas.getByText('in flight')).toBeInTheDocument();
  }
};

const quarantinedEntry = makeQuarantineEntry({
  unit: makeOutboxUnit({
    seq: 21,
    actionType: 'UPDATE_TASK',
    changes: [makeWireChange('tasks', sampleTask.id, { name: 'Duplicate name' })],
    attempts: 4
  }),
  error: {
    kind: 'permanent',
    status: 400,
    code: 'validation_not_unique',
    message: 'A task with this name already exists.',
    field: 'name'
  }
});

export const Quarantined: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: [quarantinedEntry] }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Quarantined (1)')).toBeInTheDocument();
    expect(canvas.getByText(/validation_not_unique/)).toBeInTheDocument();
  }
};

export const Offline: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        status: {
          phase: 'offline',
          lastError: { kind: 'network', status: 0, message: 'Could not reach the server.' },
          nextRetryAt: new Date(Date.now() + 30_000).toISOString()
        },
        outbox: [pendingUnit]
      })
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('offline')).toBeInTheDocument();
  }
};

export const HighlightsUnit: Story = {
  args: { highlightSeq: quarantinedEntry.unit.seq },
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: [quarantinedEntry] }))],
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('.is-highlighted')).toBeInTheDocument();
    });
  }
};

export const DiscardAsksForConfirmation: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: [quarantinedEntry] }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.click(canvas.getByText('Discard'));
    await waitFor(() => {
      expect(canvas.getByText(/can.t be undone/i)).toBeInTheDocument();
    });
  }
};

// B7.4: an outbox that failed to load/migrate is quarantined whole as a synthetic `seq: -1` entry
// (`outbox.ts`'s `QuarantineStore.addRaw`) — no `changes` to summarize, no Retry (there's nothing valid to
// resend), just Export (the raw payload) and Discard.
const unmigratableEntry = makeQuarantineEntry({
  unit: {
    seq: -1,
    createdAt: new Date().toISOString(),
    actionType: 'UNMIGRATABLE_OUTBOX',
    changes: [],
    attempts: 0
  },
  error: { kind: 'permanent', status: 0, message: 'outbox failed to load/migrate' }
});

export const UnmigratableOutboxQuarantine: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: [unmigratableEntry] }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Unreadable saved changes')).toBeInTheDocument();
    expect(canvas.queryByText('Retry')).not.toBeInTheDocument();
    expect(canvas.getByText('Export JSON')).toBeInTheDocument();
    expect(canvas.getByText('Discard')).toBeInTheDocument();
  }
};

const recoverySlot = makeRecoverySlot({
  reason: 'count-regressed',
  data: {
    tasks: [{ ...sampleTask, name: 'Something only the recovery slot remembers' }],
    projects: [],
    tags: [],
    settings: EMPTY_USER_SETTINGS
  }
});

export const Recovery: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ recovery: [recoverySlot] }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Recovery (1)')).toBeInTheDocument();
    expect(canvas.getByText('Records went missing from the server')).toBeInTheDocument();
    // sampleTask still exists in `sampleData` (the story's `things.initialData`), just with a different
    // name — the diff should say "differs", not "missing".
    expect(canvas.getByText(/differs \(name\)/)).toBeInTheDocument();
  }
};

export const RecoveryDiscardAsksForConfirmation: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ recovery: [recoverySlot] }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.click(canvas.getByText('Discard'));
    await waitFor(() => {
      expect(canvas.getByText(/can.t be undone/i)).toBeInTheDocument();
    });
  }
};

// MOBILE_SPEC.md §6 / CONVERSION_SPEC.md: mobile variant.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        status: { phase: 'flushing' },
        outbox: [pendingUnit],
        quarantine: [quarantinedEntry],
        recovery: [recoverySlot],
        log: makeLogEntries(2),
        recentlyDeleted: [makeRecentlyDeletedEntry()]
      })
    )
  ]
};
