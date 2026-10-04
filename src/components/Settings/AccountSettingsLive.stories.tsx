import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fn, spyOn, userEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { SyncContext } from '../../sync/status';
import { createFakeSyncEngine } from '../../sync/test/fakeEngine';
import { ModalHost } from '../../test/ModalHost';
import { AccountSettingsLive } from './AccountSettingsLive';

// P5 (PREFERENCES.md PR4): Settings → Account wired to the sync actions and the shared export. The fake
// engine's callbacks stand in for `logout` / `logoutAndErase`; each story gets its own spies so nothing
// leaks between stories. The unsent-changes warning is one shared modal slot, so stories stop at the dialog
// rather than clicking through it (see the note in `persistence/DevMenu.stories.tsx`'s history).

const UNSENT = [
  {
    seq: 1,
    createdAt: new Date().toISOString(),
    actionType: 'SET_ITEM_NAME',
    changes: [],
    attempts: 0
  }
];

function withEngine(engine: ReturnType<typeof createFakeSyncEngine>) {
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

const MOBILE = { viewport: { value: 'iphone16' } };

const meta: Meta<typeof AccountSettingsLive> = {
  title: 'Settings/AccountSettingsLive',
  component: AccountSettingsLive,
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  },
  args: { mode: 'pocketbase' }
};

export default meta;

type Story = StoryObj<typeof AccountSettingsLive>;

function warningActions(canvasElement: HTMLElement) {
  const actions = canvasElement.ownerDocument.body.querySelector('.c-erase-warning__actions');
  if (!actions) throw new Error('erase warning dialog not open');
  return within(actions as HTMLElement);
}

const onLogout = fn();
export const LogsOut: Story = {
  decorators: [withEngine(createFakeSyncEngine({ onLogout }))],
  play: async ({ canvasElement }) => {
    onLogout.mockClear();
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(onLogout).toHaveBeenCalledTimes(1));
  }
};
export const LogsOutMobile: Story = { ...LogsOut, globals: MOBILE };

const onEraseNothing = fn();
export const EraseWithNothingPendingErasesAtOnce: Story = {
  decorators: [withEngine(createFakeSyncEngine({ onLogoutAndErase: onEraseNothing }))],
  play: async ({ canvasElement }) => {
    onEraseNothing.mockClear();
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Log out and erase' }));
    await waitFor(() => expect(onEraseNothing).toHaveBeenCalledTimes(1));
    expect(canvasElement.ownerDocument.body.querySelector('.c-erase-warning')).toBeNull();
  }
};
export const EraseWithNothingPendingErasesAtOnceMobile: Story = {
  ...EraseWithNothingPendingErasesAtOnce,
  globals: MOBILE
};

const onErasePending = fn();
export const EraseWithPendingWritesWarnsFirst: Story = {
  decorators: [
    withEngine(createFakeSyncEngine({ outbox: UNSENT, onLogoutAndErase: onErasePending }))
  ],
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Log out and erase' }));
    await waitFor(() => {
      const actions = warningActions(canvasElement);
      expect(actions.getByText('Export JSON')).toBeInTheDocument();
      expect(actions.getByText('Cancel')).toBeInTheDocument();
      expect(actions.getByText('Erase anyway')).toBeInTheDocument();
    });
    expect(
      canvasElement.ownerDocument.body.querySelector('.c-erase-warning__message')
    ).toHaveTextContent(/1 unsent change/);
    expect(onErasePending).not.toHaveBeenCalled();
  }
};
export const EraseWithPendingWritesWarnsFirstMobile: Story = {
  ...EraseWithPendingWritesWarnsFirst,
  globals: MOBILE
};

export const ExportDownloadsTheSnapshot: Story = {
  decorators: [withEngine(createFakeSyncEngine())],
  play: async ({ canvasElement }) => {
    const create = spyOn(URL, 'createObjectURL').mockReturnValue('blob:toverse-test');
    const revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloaded = '';
    const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloaded = this.download;
    });
    try {
      await userEvent.click(within(canvasElement).getByRole('button', { name: 'Export my data' }));
      await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
      expect(create).toHaveBeenCalledTimes(1);
      expect(downloaded).toMatch(/^toverse-snapshot-\d{4}-\d{2}-\d{2}\.json$/);
    } finally {
      create.mockRestore();
      revoke.mockRestore();
      click.mockRestore();
    }
  }
};
export const ExportDownloadsTheSnapshotMobile: Story = {
  ...ExportDownloadsTheSnapshot,
  globals: MOBILE
};

export const LocalModeShowsExportOnly: Story = {
  args: { mode: 'local' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('button', { name: 'Export my data' })).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Log out and erase' })).not.toBeInTheDocument();
  }
};
export const LocalModeShowsExportOnlyMobile: Story = {
  ...LocalModeShowsExportOnly,
  globals: MOBILE
};
