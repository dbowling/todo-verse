import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { SyncContext } from '../../sync/status';
import { createFakeSyncEngine } from '../../sync/test/fakeEngine';
import { makeRecoverySlot } from '../../sync/test/syncFixtures';
import { ModalHost } from '../../test/ModalHost';
import { RollbackBanner } from './RollbackBanner';

// SYNC_DESIGN.md §10.3 step 4 / B7.2 — no Ember original, new for Toverse.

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

const meta: Meta<typeof RollbackBanner> = {
  title: 'Sync/RollbackBanner',
  component: RollbackBanner,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof RollbackBanner>;

// No `SyncContext` at all — must render nothing.
export const Default: Story = {
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.c-rollback-banner')).not.toBeInTheDocument();
  }
};

// A `SyncContext` with no rollback recovery slot — also nothing to show.
export const NoRollback: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine())],
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.c-rollback-banner')).not.toBeInTheDocument();
  }
};

const rollbackSlot = makeRecoverySlot({ reason: 'count-regressed' });

export const Visible: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ recovery: [rollbackSlot] }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/gone back in time/)).toBeInTheDocument();
  }
};

// Already dismissed — nothing shows, even though the slot is still there (Recovery section still lists it).
export const AlreadyDismissed: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({ recovery: [makeRecoverySlot({ bannerDismissed: true })] })
    )
  ],
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.c-rollback-banner')).not.toBeInTheDocument();
  }
};

export const DismissCallsAction: Story = {
  decorators: [
    withFakeEngine(
      createFakeSyncEngine({
        recovery: [rollbackSlot],
        onDismissRecoveryBanner: id => {
          (window as unknown as { __dismissedSlot?: string }).__dismissedSlot = id;
        }
      })
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.click(canvas.getByText('Dismiss'));
    await waitFor(() => {
      expect((window as unknown as { __dismissedSlot?: string }).__dismissedSlot).toBe(
        rollbackSlot.id
      );
    });
  }
};

export const OpensSyncPanel: Story = {
  decorators: [withFakeEngine(createFakeSyncEngine({ recovery: [rollbackSlot] }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.click(canvas.getByText('View Recovery'));

    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => {
      expect(body.getByText(/^Recovery \(/)).toBeInTheDocument();
    });
  }
};

// MOBILE_SPEC.md §6 / CONVERSION_SPEC.md: mobile variant.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  decorators: [withFakeEngine(createFakeSyncEngine({ recovery: [rollbackSlot] }))]
};
