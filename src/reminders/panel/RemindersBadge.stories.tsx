import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { RemindersBadge } from './RemindersBadge';

// R5: the per-task Reminders badge (REMINDERS_SYNC.md §9.2). Props only; R7 places it on the task row and in
// the editor.

const meta: Meta<typeof RemindersBadge> = {
  title: 'Settings/RemindersBadge',
  component: RemindersBadge,
  tags: ['autodocs'],
  args: { onOpen: fn() }
};

export default meta;

type Story = StoryObj<typeof RemindersBadge>;

/** The row form: the glyph alone, named for assistive tech and as a tooltip. */
export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const badge = canvas.getByRole('button', { name: 'Open in Reminders' });
    expect(badge).toHaveAttribute('title', 'Open in Reminders');
    await userEvent.click(badge);
    expect(args.onOpen).toHaveBeenCalledTimes(1);
  }
};

/** The editor form: the glyph with its action spelled out. */
export const WithLabel: Story = {
  args: { showLabel: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Open in Reminders' }));
    expect(args.onOpen).toHaveBeenCalledTimes(1);
  }
};

/** The bridge is paused or unreachable: dimmed, still opens the reminder. */
export const Muted: Story = {
  args: { muted: true, showLabel: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('button', { name: 'Open in Reminders' })).toHaveClass('is-muted');
  }
};

/** No action given (no way to open Reminders here): a plain glyph that only says the to-do is linked. */
export const NotInteractive: Story = {
  args: { onOpen: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByRole('button')).not.toBeInTheDocument();
    expect(canvas.getByRole('img', { name: 'Linked to Reminders' })).toBeInTheDocument();
  }
};

/** Beside a task title, as R7 will place it, to check the glyph's size against body text. */
export const NextToATitle: Story = {
  render: args => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16 }}>
      <span>Call the dentist</span>
      <RemindersBadge {...args} />
    </div>
  )
};

export const Mobile: Story = {
  ...Default,
  globals: { viewport: { value: 'iphone16' } }
};
