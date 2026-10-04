import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../.storybook/preview';
import { SyncContext } from '../sync/status';
import { createFakeSyncEngine } from '../sync/test/fakeEngine';
import { ModalHost } from '../test/ModalHost';
import { DevMenu } from './DevMenu';

// P5: Log out and Log out and erase moved to Settings → Account (stories in
// `components/Settings/AccountSettingsLive.stories.tsx`); the dev menu keeps Export JSON, Sync panel,
// Feature flags and, in local mode, Reset and Import.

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
    // P5: the account actions moved to Settings → Account; the dev menu keeps Export JSON, the panels.
    expect(canvas.getByText('Export JSON')).toBeInTheDocument();
    expect(canvas.getByText('Sync panel')).toBeInTheDocument();
    expect(canvas.queryByText('Log out')).not.toBeInTheDocument();
    expect(canvas.queryByText('Log out and erase')).not.toBeInTheDocument();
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
