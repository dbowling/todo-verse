import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import { FakeRemindersAdapter, type FakeRemindersOptions } from '../adapter/fake';
import { DEFAULT_SETTINGS } from '../types';
import { AppleRemindersSection } from './AppleRemindersSection';
import {
  SAMPLE_CONNECTED,
  SAMPLE_LISTS,
  SAMPLE_NOW,
  SAMPLE_PREVIEW,
  SAMPLE_PROJECTS,
  SAMPLE_REMINDERS,
  SAMPLE_TASK_TITLES
} from './fixtures';
import { useAppleRemindersMockup } from './useAppleRemindersMockup';
import { defaultSelections, type ListSelection } from './viewModel';

// R5 mockup (REMINDERS_SYNC.md §9): one story per state of the Apple Reminders section, a compact variant of
// the main ones, and an interactive Default that walks connect → choose → preview → syncing against a
// `FakeRemindersAdapter`. Everything is sample data; R6 wires the live bridge.

const meta: Meta<typeof AppleRemindersSection> = {
  title: 'Settings/AppleRemindersSection',
  component: AppleRemindersSection,
  tags: ['autodocs'],
  args: {
    view: { status: 'disconnected' },
    projects: SAMPLE_PROJECTS,
    now: SAMPLE_NOW,
    onConnect: fn(),
    onOpenPrivacySettings: fn(),
    onPairingsChange: fn(),
    onContinue: fn(),
    onStart: fn(),
    onChangeLists: fn(),
    onSyncNow: fn(),
    onSettingsChange: fn(),
    onPause: fn(),
    onResume: fn(),
    onDisconnect: fn(),
    onTakeOver: fn(),
    onOpenReminder: fn()
  },
  decorators: [
    Story => (
      <div style={{ maxWidth: 560, padding: 16 }}>
        <Story />
      </div>
    )
  ]
};

export default meta;

type Story = StoryObj<typeof AppleRemindersSection>;

const COMPACT = { globals: { viewport: { value: 'iphone16' } } } as const;

// --- Interactive, on the fake adapter ------------------------------------------------------------------------

/** The adapter of the story that rendered last, so a play test can act as System Settings would. */
let lastAdapter: FakeRemindersAdapter | undefined;

function Interactive({ adapter: adapterOptions }: { adapter: FakeRemindersOptions }) {
  const [adapter] = useState(() => {
    const created = new FakeRemindersAdapter({
      lists: SAMPLE_LISTS,
      reminders: SAMPLE_REMINDERS,
      ...adapterOptions
    });
    lastAdapter = created;
    return created;
  });
  const { ready, props } = useAppleRemindersMockup(adapter, {
    projects: SAMPLE_PROJECTS,
    taskTitles: SAMPLE_TASK_TITLES,
    now: () => SAMPLE_NOW
  });
  return ready ? <AppleRemindersSection {...props} /> : null;
}

export const Default: Story = {
  render: () => <Interactive adapter={{ status: 'notDetermined' }} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect to Reminders' }));

    // The system prompt was granted: the lists appear, the default one already ticked and paired with Inbox.
    expect(await canvas.findByText('Choose the lists to keep in step')).toBeInTheDocument();
    expect(canvas.getByRole('checkbox', { name: /^Reminders/ })).toBeChecked();
    expect(canvas.getByRole('checkbox', { name: /^Home/ })).not.toBeChecked();
    expect(canvas.getByRole('combobox', { name: 'Where Reminders goes in Toverse' })).toHaveValue(
      'inbox'
    );
  }
};

export const ConnectChoosePreviewStart: Story = {
  render: () => <Interactive adapter={{ status: 'notDetermined' }} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect to Reminders' }));
    await canvas.findByText('Choose the lists to keep in step');

    // Tick Home and pair it with a project.
    await userEvent.click(canvas.getByRole('checkbox', { name: /^Home/ }));
    const select = await canvas.findByRole('combobox', { name: 'Where Home goes in Toverse' });
    expect(select).toHaveValue('inbox');
    await userEvent.selectOptions(select, `project:${SAMPLE_PROJECTS[0].id}`);
    expect(select).toHaveValue(`project:${SAMPLE_PROJECTS[0].id}`);

    // Read-only lists can't be ticked.
    expect(canvas.getByRole('checkbox', { name: /^Family calendar/ })).toBeDisabled();
    expect(canvas.getByText("Can't be changed from here")).toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }));
    const preview = await canvas.findByTestId('reminders-preview');
    expect(within(preview).getAllByRole('listitem')).toHaveLength(4);
    expect(within(preview).getByText(/stay in Reminders only/)).toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: 'Start syncing' }));
    expect(await canvas.findByText(/Synced just now · \d+ to-dos in 2 lists/)).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Sync now' })).toBeEnabled();
    const table = canvas.getByRole('table');
    expect(within(table).getByText('Inbox')).toBeInTheDocument();
    expect(within(table).getByText(SAMPLE_PROJECTS[0].name)).toBeInTheDocument();
  }
};

export const PauseResumeDisconnect: Story = {
  render: () => <Interactive adapter={{ status: 'fullAccess' }} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Continue' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Start syncing' }));

    await userEvent.click(await canvas.findByRole('button', { name: 'Pause' }));
    expect(await canvas.findByText('Paused')).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Resume' }));
    expect(await canvas.findByText(/Synced just now/)).toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: 'Disconnect' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Keep the reminders' }));
    expect(await canvas.findByRole('button', { name: 'Connect to Reminders' })).toBeInTheDocument();
  }
};

export const DeniedThenGranted: Story = {
  render: () => (
    <Interactive adapter={{ status: 'notDetermined', requestAccessOutcome: 'denied' }} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Connect to Reminders' }));
    expect(await canvas.findByText("Toverse doesn't have access to Reminders")).toBeInTheDocument();

    // Granting access in System Settings makes the section come alive without a relaunch (§9.1 step 2).
    await userEvent.click(canvas.getByRole('button', { name: 'Open System Settings' }));
    expect(lastAdapter?.openedPrivacySettings).toBe(1);
    lastAdapter?.setStatus('fullAccess');
    expect(await canvas.findByText('Choose the lists to keep in step')).toBeInTheDocument();
  }
};

export const Mobile: Story = { ...Default, ...COMPACT };

// --- Not connected -------------------------------------------------------------------------------------------

export const Unsupported: Story = {
  args: { view: { status: 'unsupported' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Available in the Mac app on macOS 14 or later')).toBeInTheDocument();
    expect(canvas.queryByRole('button')).not.toBeInTheDocument();
    expect(canvas.queryByRole('switch')).not.toBeInTheDocument();
  }
};

export const UnsupportedWithReason: Story = {
  args: {
    view: {
      status: 'unsupported',
      reason: 'This build runs in a browser, which can’t reach Reminders.'
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/runs in a browser/)).toBeInTheDocument();
    expect(canvas.queryByRole('button')).not.toBeInTheDocument();
  }
};

export const UnsupportedMobile: Story = { ...Unsupported, ...COMPACT };

export const Disconnected: Story = {
  args: { view: { status: 'disconnected' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Connect to Reminders' }));
    expect(args.onConnect).toHaveBeenCalledTimes(1);
  }
};

export const DisconnectedMobile: Story = { ...Disconnected, ...COMPACT };

export const Denied: Story = {
  args: { view: { status: 'denied' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText("Toverse doesn't have access to Reminders")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Open System Settings' }));
    expect(args.onOpenPrivacySettings).toHaveBeenCalledTimes(1);
  }
};

export const DeniedMobile: Story = { ...Denied, ...COMPACT };

export const Restricted: Story = {
  args: { view: { status: 'restricted' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText("Toverse doesn't have access to Reminders")).toBeInTheDocument();
    expect(canvas.getByText(/restricted on this Mac/)).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Open System Settings' }));
    expect(args.onOpenPrivacySettings).toHaveBeenCalledTimes(1);
  }
};

// --- Choosing lists ------------------------------------------------------------------------------------------

/** Keeps the ticks and targets in local state, so the picker can be clicked through in Storybook. */
function ChoosingWithState(props: React.ComponentProps<typeof AppleRemindersSection>) {
  const initial = props.view.status === 'choosing' ? props.view.selections : [];
  const [selections, setSelections] = useState<ListSelection[]>(initial);
  const view = props.view.status === 'choosing' ? { ...props.view, selections } : props.view;
  return (
    <AppleRemindersSection
      {...props}
      view={view}
      onPairingsChange={next => {
        setSelections(next);
        props.onPairingsChange(next);
      }}
    />
  );
}

export const ChoosingLists: Story = {
  args: {
    view: {
      status: 'choosing',
      lists: SAMPLE_LISTS,
      selections: defaultSelections(SAMPLE_LISTS),
      settings: { ...DEFAULT_SETTINGS }
    }
  },
  render: args => <ChoosingWithState {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);

    // The default list is pre-ticked and paired with Inbox; Exchange and iCloud lists show their source.
    expect(canvas.getByRole('checkbox', { name: /^Reminders/ })).toBeChecked();
    expect(canvas.getByText('Exchange · dan@northlander.org')).toBeInTheDocument();
    expect(canvas.getByRole('checkbox', { name: /^Family calendar/ })).toBeDisabled();

    await userEvent.click(canvas.getByRole('checkbox', { name: /^Groceries/ }));
    expect(args.onPairingsChange).toHaveBeenLastCalledWith([
      { listId: 'list-reminders', target: { kind: 'inbox' } },
      { listId: 'list-groceries', target: { kind: 'inbox' } }
    ]);

    // "New project named like the list" is one of the choices.
    const select = await canvas.findByRole('combobox', { name: 'Where Groceries goes in Toverse' });
    await userEvent.selectOptions(select, 'new');
    expect(args.onPairingsChange).toHaveBeenLastCalledWith([
      { listId: 'list-reminders', target: { kind: 'inbox' } },
      { listId: 'list-groceries', target: { kind: 'newProject' } }
    ]);
    expect(
      within(select).getByRole('option', { name: 'New project named “Groceries”' })
    ).toBeTruthy();

    // The outbound switch is off by default; the alarm time starts at 09:00.
    expect(canvas.getByRole('switch', { name: 'Send to-dos to Reminders' })).not.toBeChecked();
    expect(canvas.getByLabelText('Deadline alarm time')).toHaveValue('09:00');

    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }));
    expect(args.onContinue).toHaveBeenCalledTimes(1);
  }
};

export const ChoosingListsMobile: Story = { ...ChoosingLists, ...COMPACT };

export const ChoosingNothingTicked: Story = {
  args: {
    view: {
      status: 'choosing',
      lists: SAMPLE_LISTS,
      selections: [],
      settings: { ...DEFAULT_SETTINGS }
    }
  },
  render: args => <ChoosingWithState {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(canvas.getByText('Tick at least one list to continue.')).toBeInTheDocument();
  }
};

// --- Preview (§9.3) ------------------------------------------------------------------------------------------

export const Preview: Story = {
  args: { view: { status: 'preview', preview: SAMPLE_PREVIEW } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const preview = canvas.getByTestId('reminders-preview');
    expect(within(preview).getAllByRole('listitem')).toHaveLength(4);
    expect(within(preview).getByText('12 reminders')).toBeInTheDocument();
    expect(within(preview).getByText('5 to-dos')).toBeInTheDocument();
    expect(within(preview).getByText('2 pairs')).toBeInTheDocument();
    expect(within(preview).getByText('3 repeating reminders')).toBeInTheDocument();
    expect(within(preview).getByText(/“Renew passport” and “Buy filters”/)).toBeInTheDocument();
    expect(canvas.getByTestId('reminders-lossy-note')).toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: 'Change lists' }));
    expect(args.onChangeLists).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Start syncing' }));
    expect(args.onStart).toHaveBeenCalledTimes(1);
  }
};

export const PreviewMobile: Story = { ...Preview, ...COMPACT };

export const PreviewOutboundOff: Story = {
  args: {
    view: {
      status: 'preview',
      preview: { ...SAMPLE_PREVIEW, toReminders: null, duplicates: { count: 0, titles: [] } }
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/To-dos stay in Toverse for now/)).toBeInTheDocument();
    expect(canvas.getByText(/No items look like the same thing/)).toBeInTheDocument();
  }
};

// --- Connected (§9.2) ----------------------------------------------------------------------------------------

export const Syncing: Story = {
  args: { view: { status: 'syncing', ...SAMPLE_CONNECTED } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Synced just now · 48 to-dos in 3 lists')).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Sync now' }));
    expect(args.onSyncNow).toHaveBeenCalledTimes(1);

    // Pairings: both names.
    const table = canvas.getByRole('table');
    expect(within(table).getByText('Home')).toBeInTheDocument();
    expect(within(table).getByText(SAMPLE_PROJECTS[0].name)).toBeInTheDocument();
    expect(within(table).getByText('Inbox')).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Change lists' }));
    expect(args.onChangeLists).toHaveBeenCalledTimes(1);

    expect(canvas.getByText('3 repeating reminders stay in Reminders only.')).toBeInTheDocument();
    expect(canvas.getByTestId('reminders-lossy-note')).toHaveTextContent(
      "Tags, checklists, flags and priorities stay in the app you set them in. Repeating reminders aren't synced."
    );
    expect(canvas.getByRole('link', { name: 'Learn more' })).toHaveAttribute(
      'href',
      '/docs/ways-of-working/apple-reminders/'
    );

    // Settings: outbound off by default, 09:00, "remove" on trash.
    const outbound = canvas.getByRole('switch', { name: 'Send to-dos to Reminders' });
    expect(outbound).not.toBeChecked();
    await userEvent.click(outbound);
    expect(args.onSettingsChange).toHaveBeenLastCalledWith({ outbound: true });

    const alarm = canvas.getByLabelText('Deadline alarm time');
    expect(alarm).toHaveValue('09:00');
    fireEvent.change(alarm, { target: { value: '18:30' } });
    expect(args.onSettingsChange).toHaveBeenLastCalledWith({ deadlineAlarmTime: '18:30' });

    expect(canvas.getByRole('radio', { name: 'Delete the reminder' })).toBeChecked();
    await userEvent.click(canvas.getByRole('radio', { name: 'Complete the reminder' }));
    expect(args.onSettingsChange).toHaveBeenLastCalledWith({ deleteBehavior: 'complete' });

    await userEvent.click(canvas.getByRole('button', { name: 'Pause' }));
    expect(args.onPause).toHaveBeenCalledTimes(1);
  }
};

export const SyncingMobile: Story = { ...Syncing, ...COMPACT };

export const RecentActivity: Story = {
  args: { view: { status: 'syncing', ...SAMPLE_CONNECTED } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const details = canvas.getByTestId('reminders-activity') as HTMLDetailsElement;
    // Collapsed until asked for.
    expect(details.open).toBe(false);
    await userEvent.click(within(details).getByText('Recent activity'));
    await waitFor(() => expect(details.open).toBe(true));
    expect(within(details).getByText(/Kept Toverse’s title for “Taxes”/)).toBeInTheDocument();

    await userEvent.click(within(details).getAllByRole('button', { name: 'Open in Reminders' })[0]);
    expect(args.onOpenReminder).toHaveBeenCalledWith('rem-1');
  }
};

export const SyncingWaiting: Story = {
  args: {
    view: {
      status: 'syncing',
      ...SAMPLE_CONNECTED,
      sync: { lastSyncedAt: null, todoCount: 0, listCount: 3 },
      repeatingCount: 0,
      log: []
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Waiting for Reminders…')).toBeInTheDocument();
    expect(canvas.queryByTestId('reminders-repeating')).not.toBeInTheDocument();
  }
};

export const SyncingInFlight: Story = {
  args: {
    view: {
      status: 'syncing',
      ...SAMPLE_CONNECTED,
      sync: { ...SAMPLE_CONNECTED.sync, syncing: true }
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Syncing…')).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  }
};

export const SaveError: Story = {
  args: {
    view: {
      status: 'syncing',
      ...SAMPLE_CONNECTED,
      saveError: { count: 2, message: 'Reminders reported: the list is read-only.' }
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('alert')).toHaveTextContent(
      "2 reminders couldn't be saved. They'll be retried on the next sync."
    );
  }
};

export const Paused: Story = {
  args: { view: { status: 'paused', ...SAMPLE_CONNECTED } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Paused')).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Sync now' })).not.toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Resume' }));
    expect(args.onResume).toHaveBeenCalledTimes(1);
  }
};

export const Revoked: Story = {
  args: { view: { status: 'revoked', ...SAMPLE_CONNECTED } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Access to Reminders was turned off')).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Open System Settings' }));
    expect(args.onOpenPrivacySettings).toHaveBeenCalledTimes(1);
    // Links are kept, so the pairings are still listed.
    expect(canvas.getByRole('table')).toBeInTheDocument();
  }
};

export const RevokedMobile: Story = { ...Revoked, ...COMPACT };

export const Elsewhere: Story = {
  args: { view: { status: 'elsewhere', deviceName: 'Dan’s MacBook' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Reminders sync is running on Dan’s MacBook')).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Take over' }));
    expect(args.onTakeOver).toHaveBeenCalledTimes(1);
  }
};

export const ElsewhereMobile: Story = { ...Elsewhere, ...COMPACT };

// --- Disconnect (§9.2) ---------------------------------------------------------------------------------------

export const DisconnectConfirm: Story = {
  args: { view: { status: 'syncing', ...SAMPLE_CONNECTED } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Disconnect' }));

    const dialog = await canvas.findByRole('alertdialog');
    expect(within(dialog).getByText(/never removed/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Keep the reminders' })).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Remove the ones Toverse created' })
    ).toBeInTheDocument();

    // Cancel closes it without disconnecting.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(canvas.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(args.onDisconnect).not.toHaveBeenCalled();

    await userEvent.click(canvas.getByRole('button', { name: 'Disconnect' }));
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Remove the ones Toverse created' })
    );
    expect(args.onDisconnect).toHaveBeenCalledWith(false);
  }
};

export const DisconnectKeepReminders: Story = {
  args: { view: { status: 'syncing', ...SAMPLE_CONNECTED } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Disconnect' }));
    await userEvent.click(await canvas.findByRole('button', { name: 'Keep the reminders' }));
    expect(args.onDisconnect).toHaveBeenCalledWith(true);
  }
};

export const DisconnectConfirmMobile: Story = { ...DisconnectConfirm, ...COMPACT };
