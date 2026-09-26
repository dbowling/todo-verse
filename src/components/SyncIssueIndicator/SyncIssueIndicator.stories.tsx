import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData, sampleProject, sampleTask } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { SyncContext } from '../../sync/status';
import { createFakeSyncEngine } from '../../sync/test/fakeEngine';
import { makeQuarantineEntry, makeWireChange } from '../../sync/test/syncFixtures';
import { ModalHost } from '../../test/ModalHost';
import { SyncIssueIndicator } from './SyncIssueIndicator';

// SYNC_DESIGN.md §14.1 (D16, B5b.7) — no Ember original, new for Toverse. `useRecordSyncIssues` (and
// therefore this component) returns `[]` outside a `SyncContext`, which is exactly the global decorator's
// default (`.storybook/preview.tsx` never provides one) — so the `Default` story below needs no extra
// setup to prove "renders nothing outside sync mode".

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

const oneIssueEntry = makeQuarantineEntry({
  unit: {
    seq: 1,
    createdAt: new Date(Date.now() - 4 * 60 * 1000).toISOString(),
    actionType: 'UPDATE_TASK',
    changes: [makeWireChange('tasks', sampleTask.id, { name: 'Renamed while offline' })],
    attempts: 2
  }
});

const severalIssuesEngine = createFakeSyncEngine({
  quarantine: [
    oneIssueEntry,
    makeQuarantineEntry({
      unit: {
        seq: 2,
        createdAt: new Date(Date.now() - 60 * 1000).toISOString(),
        actionType: 'SET_ITEMS_WHEN',
        changes: [
          makeWireChange('tasks', sampleTask.id, { upcomingAt: '2026-10-01 12:00:00.000Z' })
        ],
        attempts: 1
      },
      error: { kind: 'auth', status: 401, message: 'Session expired.' }
    })
  ]
});

const meta: Meta<typeof SyncIssueIndicator> = {
  title: 'Components/SyncIssueIndicator',
  component: SyncIssueIndicator,
  tags: ['autodocs'],
  args: {
    collection: 'tasks',
    id: sampleTask.id
  },
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof SyncIssueIndicator>;

// No `SyncContext` at all (Storybook's default) — must render nothing.
export const Default: Story = {
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.c-sync-issue-indicator')).not.toBeInTheDocument();
  }
};

export const NoIssues: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine())],
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.c-sync-issue-indicator')).not.toBeInTheDocument();
  }
};

export const OneIssue: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: [oneIssueEntry] }))],
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector('.c-sync-issue-indicator');
    expect(button).toBeInTheDocument();
    expect(button).toHaveAccessibleName('Sync problem');
  }
};

export const SeveralIssues: Story = {
  decorators: [withFakeEngine(severalIssuesEngine)]
};

// MOBILE_SPEC.md §6: a mobile variant, per CONVERSION_SPEC.md's component rules.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: [oneIssueEntry] }))]
};

// Clicking the indicator opens the details dialog (§14.1) without selecting/opening the row underneath —
// there's no row here to prove that against, but `ItemsTask`'s own stories cover that half; this proves
// the dialog itself opens with the right content.
export const OpensDialog: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: [oneIssueEntry] }))],
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector('.c-sync-issue-indicator') as HTMLElement;
    fireEvent.click(button);

    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => {
      expect(body.getByText('Sync problem')).toBeInTheDocument();
    });
    expect(body.getByText('Edited a to-do')).toBeInTheDocument();
    expect(body.getByText('Retry')).toBeInTheDocument();

    // B7.1: the raw action type is still there, behind the disclosure.
    fireEvent.click(body.getByText('Details'));
    expect(body.getByText('UPDATE_TASK')).toBeInTheDocument();
  }
};

// "Open sync panel" closes the dialog and opens the panel — there's only ever one `Modal` open at a time
// (`ModalContext`'s `modal: Modal | null`), so the dialog's content is gone once the panel is showing.
export const OpenSyncPanelReplacesDialog: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ quarantine: [oneIssueEntry] }))],
  play: async ({ canvasElement }) => {
    const button = canvasElement.querySelector('.c-sync-issue-indicator') as HTMLElement;
    fireEvent.click(button);

    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => {
      expect(body.getByText('Open sync panel')).toBeInTheDocument();
    });
    fireEvent.click(body.getByText('Open sync panel'));

    await waitFor(() => {
      expect(body.getByText('Waiting to upload (0)')).toBeInTheDocument();
    });
    expect(body.queryByText('Fields it tried to send')).not.toBeInTheDocument();
  }
};

export const WithProject: Story = {
  args: {
    collection: 'projects',
    id: sampleProject.id
  },
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        quarantine: [
          makeQuarantineEntry({
            unit: {
              seq: 3,
              createdAt: new Date().toISOString(),
              actionType: 'SET_ITEM_NAME',
              changes: [makeWireChange('projects', sampleProject.id, { name: 'Renamed project' })],
              attempts: 1
            }
          })
        ]
      })
    )
  ]
};
