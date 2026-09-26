import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, spyOn, waitFor, within } from 'storybook/test';
import { makeLogEntries } from '../test/syncFixtures';
import { LogSection } from './LogSection';

// SYNC_DESIGN.md §14/§15's Log section, B7.4 — no Ember original, new for Toverse. Unlike the panel's
// other sections this one takes its data as a plain prop (the engine already keeps it in
// `SyncSnapshot.log`), so no fake engine/`SyncContext` is needed here.

const meta: Meta<typeof LogSection> = {
  title: 'Sync/LogSection',
  component: LogSection,
  tags: ['autodocs']
};

export default meta;

type Story = StoryObj<typeof LogSection>;

export const Empty: Story = {
  args: { log: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Nothing logged yet.')).toBeInTheDocument();
    expect(canvas.getByText('Copy')).toBeDisabled();
  }
};

const entries = makeLogEntries(3);

export const WithEntries: Story = {
  args: { log: entries },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Log (3)')).toBeInTheDocument();
    // Newest first.
    const items = canvasElement.querySelectorAll('.c-sync-panel__item');
    expect(items[0].textContent).toContain(entries[2].message);
  }
};

export const CopyCopiesTheLogText: Story = {
  args: { log: entries },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const writeText = spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

    fireEvent.click(canvas.getByText('Copy'));

    await waitFor(() => {
      expect(canvas.getByText('Copied')).toBeInTheDocument();
    });
    expect(writeText).toHaveBeenCalledWith(entries.map(e => `${e.at} ${e.message}`).join('\n'));
  }
};

// MOBILE_SPEC.md §6 / CONVERSION_SPEC.md: mobile variant.
export const Compact: Story = {
  args: { log: entries },
  globals: { viewport: { value: 'iphone16' } }
};
