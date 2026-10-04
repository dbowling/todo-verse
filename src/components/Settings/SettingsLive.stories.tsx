import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { FakeRemindersAdapter } from '../../reminders/adapter/fake';
import { SAMPLE_LISTS, SAMPLE_REMINDERS } from '../../reminders/panel/fixtures';
import { RemindersProvider } from '../../reminders/status';
import { useThings } from '../../state/hooks';
import { MemoryStore } from '../../sync/storage/memory';
import { SettingsLive } from './SettingsLive';

// R6: the live Settings screen with its second section. `SettingsLive` adds "Apple Reminders" when the
// `integration.appleReminders` flag is on, and the section is the real bridge (`RemindersProvider`) running on a
// `FakeRemindersAdapter` and an in-memory store, in front of the preview's `ThingsProvider`: the same wiring the
// roots mount, with only the adapter and storage swapped. `SettingsScreen.stories.tsx` keeps the shell's own
// stories.

function Wired({ status = 'fullAccess' as const }: { status?: 'fullAccess' | 'denied' }) {
  const [adapter] = useState(
    () => new FakeRemindersAdapter({ status, lists: SAMPLE_LISTS, reminders: SAMPLE_REMINDERS })
  );
  const [storage] = useState(() => new MemoryStore());
  return (
    <RemindersProvider adapter={adapter} storage={storage} userId="story">
      <ImportedCount />
      <SettingsLive />
    </RemindersProvider>
  );
}

/** What the bridge did to the store behind the section, so the play test can see the import land. */
function ImportedCount() {
  const { data } = useThings();
  return <p data-testid="task-count">{data.tasks.length}</p>;
}

const meta: Meta<typeof SettingsLive> = {
  title: 'Settings/SettingsLive',
  component: SettingsLive,
  parameters: { flags: { 'integration.appleReminders': true } },
  render: () => <Wired />
};

export default meta;

type Story = StoryObj<typeof SettingsLive>;

export const WithAppleReminders: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nav = await canvas.findByRole('navigation', { name: 'Settings sections' });
    expect(within(nav).getByText('Ways of working')).toBeInTheDocument();

    await userEvent.click(within(nav).getByText('Apple Reminders'));
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect to Reminders' }));
    expect(await canvas.findByText('Choose the lists to keep in step')).toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Start syncing' }));

    // The default list's three reminders were imported into the store through the bridge.
    expect(await canvas.findByText(/Synced just now/)).toBeInTheDocument();
    expect(canvas.getByTestId('task-count')).toHaveTextContent('3');
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'integration.appleReminders': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Only "Ways of working": no section nav, no Reminders section.
    expect(
      await canvas.findByText(/Board view|Priority matrix|Ways of working/)
    ).toBeInTheDocument();
    expect(canvas.queryByRole('navigation', { name: 'Settings sections' })).not.toBeInTheDocument();
  }
};

export const AccessDenied: Story = {
  render: () => <Wired status="denied" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nav = await canvas.findByRole('navigation', { name: 'Settings sections' });
    await userEvent.click(within(nav).getByText('Apple Reminders'));
    expect(await canvas.findByText("Toverse doesn't have access to Reminders")).toBeInTheDocument();
  }
};
