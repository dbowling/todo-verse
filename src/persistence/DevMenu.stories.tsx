import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../.storybook/preview';
import { SyncContext } from '../sync/status';
import { createFakeSyncEngine } from '../sync/test/fakeEngine';
import { ModalHost } from '../test/ModalHost';
import { DevMenu } from './DevMenu';

// B6.3 (SYNC_DESIGN.md §13/D8): "Log out" and "Log out and erase" live in the dev menu's PocketBase mode
// for now — the owner will place them in the real UI later (see `DevMenu.tsx`'s module doc).
//
// `ThingsProvider`'s `modal` state (`useModal()`) is one shared value per rendered tree, not a stack — two
// stories that each open a dialog and read `document.body` would race each other if the test harness ever
// ran them concurrently. The "something's queued" scenario below is written as one story that opens, then
// cancels, then reopens and confirms, so nothing here depends on exactly one dialog existing at a time
// across separate stories.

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

async function openMenu(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await fireEvent.click(canvas.getByLabelText('Developer menu'));
}

// Scoped to the warning dialog's own action row: `ModalDialog`'s header close button is an icon-only
// button (accessible name "Close"), not a "Cancel" text button, but this stays scoped to avoid any
// future ambiguity between the two dialog-level "Cancel" controls.
function withinEraseWarningActions(canvasElement: HTMLElement) {
  const actions = canvasElement.ownerDocument.body.querySelector('.c-erase-warning__actions');
  if (!actions) throw new Error('erase warning dialog not open');
  return within(actions as HTMLElement);
}

const meta: Meta<typeof DevMenu> = {
  title: 'Sync/DevMenu',
  component: DevMenu,
  tags: ['autodocs'],
  args: { mode: 'pocketbase' },
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  },
  decorators: [withFakeEngine(createFakeSyncEngine())]
};

export default meta;

type Story = StoryObj<typeof DevMenu>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
    const canvas = within(canvasElement);
    expect(canvas.getByText('Log out')).toBeInTheDocument();
    expect(canvas.getByText('Log out and erase')).toBeInTheDocument();
  }
};

// F3 (FEATURE_FLAGS.md FF4): "Feature flags" shows in both modes (`mode: 'pocketbase'` here, `'local'`
// below) and opens the dev panel.
export const OpensFeatureFlagsPanel: Story = {
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
    const canvas = within(canvasElement);
    await fireEvent.click(canvas.getByText('Feature flags'));
    const body = canvasElement.ownerDocument.body;
    await waitFor(() => {
      expect(within(body).getByText('view.kanban')).toBeInTheDocument();
      expect(within(body).getByText('view.eisenhower')).toBeInTheDocument();
    });
  }
};

export const OpensFeatureFlagsPanelLocalMode: Story = {
  args: { mode: 'local' },
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
    const canvas = within(canvasElement);
    await fireEvent.click(canvas.getByText('Feature flags'));
    const body = canvasElement.ownerDocument.body;
    await waitFor(() => {
      expect(within(body).getByText('view.kanban')).toBeInTheDocument();
    });
  }
};

export const LogoutCallsAction: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        onLogout: () => {
          (window as unknown as { __devMenuLoggedOut?: boolean }).__devMenuLoggedOut = true;
        }
      })
    )
  ],
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
    const canvas = within(canvasElement);
    await fireEvent.click(canvas.getByText('Log out'));
    await waitFor(() => {
      expect((window as unknown as { __devMenuLoggedOut?: boolean }).__devMenuLoggedOut).toBe(true);
    });
  }
};

// Nothing unsent or failed — erases straight away, no warning dialog.
export const EraseWithNothingPendingSkipsWarning: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        onLogoutAndErase: () => {
          (
            window as unknown as { __devMenuErasedNothingPending?: boolean }
          ).__devMenuErasedNothingPending = true;
        }
      })
    )
  ],
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
    const canvas = within(canvasElement);
    await fireEvent.click(canvas.getByText('Log out and erase'));

    await waitFor(() => {
      expect(
        (window as unknown as { __devMenuErasedNothingPending?: boolean })
          .__devMenuErasedNothingPending
      ).toBe(true);
    });
    expect(
      canvasElement.ownerDocument.body.querySelector('.c-erase-warning')
    ).not.toBeInTheDocument();
  }
};

// Something unsent — warns first (with the right counts wired through) instead of erasing straight away.
// `EraseWarningDialog`'s own stories already cover its Export/Cancel/Erase button behavior in isolation;
// this only needs to prove `DevMenu` shows that dialog, with the live snapshot's counts, instead of calling
// `logoutAndErase()` directly — so it stops after the dialog appears rather than clicking further into it
// (avoiding a second open/close cycle racing `ModalDialog`'s `AnimatePresence` exit in the same test).
export const EraseWithPendingWritesWarnsFirst: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        outbox: [
          {
            seq: 1,
            createdAt: new Date().toISOString(),
            actionType: 'SET_ITEM_NAME',
            changes: [],
            attempts: 0
          }
        ],
        onLogoutAndErase: () => {
          (window as unknown as { __devMenuErasedPending?: boolean }).__devMenuErasedPending = true;
        }
      })
    )
  ],
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
    const canvas = within(canvasElement);
    await fireEvent.click(canvas.getByText('Log out and erase'));

    await waitFor(() => {
      const actions = withinEraseWarningActions(canvasElement);
      expect(actions.getByText('Export JSON')).toBeInTheDocument();
      expect(actions.getByText('Cancel')).toBeInTheDocument();
      expect(actions.getByText('Erase anyway')).toBeInTheDocument();
    });
    const message = canvasElement.ownerDocument.body.querySelector('.c-erase-warning__message');
    expect(message).toHaveTextContent(/1 unsent change/);
    expect(
      (window as unknown as { __devMenuErasedPending?: boolean }).__devMenuErasedPending
    ).not.toBe(true);
  }
};
