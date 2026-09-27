import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { FlagKey } from '../../flags/registry';
import { WaysOfWorking, type WaysOfWorkingFlag } from './WaysOfWorking';

// F7 mockup (FEATURE_FLAGS.md §6): sample data standing in for F8's live PocketBase source. Both of
// today's opt-in flags (`view.kanban`/`view.eisenhower`), matching the copy the F6 migration seeds.

const SAMPLE_FLAGS: WaysOfWorkingFlag[] = [
  {
    key: 'view.kanban' as FlagKey,
    title: 'Board view',
    details:
      'See your to-dos as columns (Inbox, Today, Upcoming, Anytime, Someday and Done) and drag ' +
      'them between columns to reschedule. A quick way to plan your week at a glance.',
    value: false,
    hasOverride: false
  },
  {
    key: 'view.eisenhower' as FlagKey,
    title: 'Priority matrix',
    details:
      'Sort your to-dos into a grid by urgency and importance, so the ones that are both stand out ' +
      'from the ones that are neither. Good for a quick gut-check on where to spend today.',
    value: false,
    hasOverride: false
  }
];

const meta: Meta<typeof WaysOfWorking> = {
  title: 'Settings/WaysOfWorking',
  component: WaysOfWorking,
  tags: ['autodocs'],
  args: {
    flags: SAMPLE_FLAGS,
    onToggle: fn(),
    onUseDefault: fn()
  }
};

export default meta;

type Story = StoryObj<typeof WaysOfWorking>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Board view')).toBeInTheDocument();
    expect(canvas.getAllByText('Default')).toHaveLength(2);
    const switchEl = canvas
      .getByTestId('ways-of-working-switch-view.kanban')
      .querySelector('input');
    expect(switchEl).not.toBeChecked();
  }
};

export const OneOn: Story = {
  args: {
    flags: [{ ...SAMPLE_FLAGS[0], value: true, hasOverride: true }, SAMPLE_FLAGS[1]]
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const switchEl = canvas
      .getByTestId('ways-of-working-switch-view.kanban')
      .querySelector('input');
    expect(switchEl).toBeChecked();
    expect(canvas.getByText('Use default')).toBeInTheDocument();
  }
};

export const Offline: Story = {
  args: {
    disabled: true
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText("Available when you're online.")).toBeInTheDocument();
    const switchEl = canvas
      .getByTestId('ways-of-working-switch-view.kanban')
      .querySelector('input');
    expect(switchEl).toBeDisabled();
  }
};

export const SaveError: Story = {
  args: {
    flags: [{ ...SAMPLE_FLAGS[0], value: true, hasOverride: true }, SAMPLE_FLAGS[1]],
    errors: { 'view.kanban': "Couldn't save — try again." }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('alert')).toHaveTextContent("Couldn't save — try again.");
  }
};

export const Unavailable: Story = {
  args: {
    unavailableReason: 'Ways of working needs an account. Sign in to customize how Toverse works.'
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/needs an account/)).toBeInTheDocument();
    expect(canvas.queryByText('Board view')).not.toBeInTheDocument();
  }
};

export const Mobile: Story = {
  ...Default,
  globals: { viewport: { value: 'iphone16' } }
};

// A stateful wrapper so clicking the switch is exercised end to end (toggle -> re-render), matching how
// `useWaysOfWorking` (F8) actually feeds this component in the real app.
function StatefulWaysOfWorking() {
  const [flags, setFlags] = useState<WaysOfWorkingFlag[]>(SAMPLE_FLAGS);
  return (
    <WaysOfWorking
      flags={flags}
      onToggle={(key, enabled) =>
        setFlags(prev =>
          prev.map(flag =>
            flag.key === key ? { ...flag, value: enabled, hasOverride: true } : flag
          )
        )
      }
      onUseDefault={key =>
        setFlags(prev =>
          prev.map(flag =>
            flag.key === key ? { ...flag, value: false, hasOverride: false } : flag
          )
        )
      }
    />
  );
}

export const TogglingUpdatesTheSwitch: Story = {
  render: () => <StatefulWaysOfWorking />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const switchEl = canvas
      .getByTestId('ways-of-working-switch-view.kanban')
      .querySelector('input')!;
    expect(switchEl).not.toBeChecked();

    await userEvent.click(switchEl);
    expect(switchEl).toBeChecked();
    expect(canvas.getByText('Use default')).toBeInTheDocument();

    await userEvent.click(canvas.getByText('Use default'));
    expect(switchEl).not.toBeChecked();
  }
};
