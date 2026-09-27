import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fireEvent, within } from 'storybook/test';
import { useGuardedKeyboard } from './useGuardedKeyboard';

// F5 (FEATURE_FLAGS.md §4): "keyboard shortcuts ... accept a flag and are omitted when off." Demonstrates
// `useGuardedKeyboard` directly (no real app shortcut is flagged today — this is the guard mechanism
// itself, for K1/E-epic to build on) with a plain always-on binding alongside a flagged one, so a play test
// can prove the flagged combo does nothing at all while its flag is off, not just that it's disabled.

function GuardedShortcutDemo() {
  const [log, setLog] = useState<string[]>([]);
  useGuardedKeyboard({
    KeyN: () => setLog(l => [...l, 'always']),
    KeyB: { handler: () => setLog(l => [...l, 'kanban-only']), flag: 'view.kanban' }
  });

  return (
    <div>
      <p>Press N (always registered) or B (behind view.kanban).</p>
      <ul data-testid="log">
        {log.map((entry, i) => (
          <li key={i}>{entry}</li>
        ))}
      </ul>
    </div>
  );
}

const meta: Meta<typeof GuardedShortcutDemo> = {
  title: 'Flags/useGuardedKeyboard',
  component: GuardedShortcutDemo,
  tags: ['autodocs']
};

export default meta;

type Story = StoryObj<typeof GuardedShortcutDemo>;

export const FlagOn: Story = {
  parameters: { flags: { 'view.kanban': true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await fireEvent.keyDown(document, { code: 'KeyB' });
    expect(canvas.getByTestId('log')).toHaveTextContent('kanban-only');
    await fireEvent.keyDown(document, { code: 'KeyN' });
    expect(canvas.getByTestId('log')).toHaveTextContent('always');
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'view.kanban': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await fireEvent.keyDown(document, { code: 'KeyB' });
    expect(canvas.getByTestId('log')).not.toHaveTextContent('kanban-only');
    await fireEvent.keyDown(document, { code: 'KeyN' });
    expect(canvas.getByTestId('log')).toHaveTextContent('always');
  }
};

export const FlagOnMobile: Story = {
  ...FlagOn,
  globals: { viewport: { value: 'iphone16' } }
};

export const FlagOffMobile: Story = {
  ...FlagOff,
  globals: { viewport: { value: 'iphone16' } }
};
