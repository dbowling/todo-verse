import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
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
  // Effects run in declaration order, so once this one has run the hook's keydown listener is attached.
  // Under production React (`storybook build`, Chromatic) effects can still be pending when the play
  // function starts, and a key pressed before then is lost.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  return (
    <div data-ready={ready || undefined}>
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
    await waitFor(() => expect(canvasElement.querySelector('[data-ready]')).toBeInTheDocument());
    await fireEvent.keyDown(document, { code: 'KeyB' });
    await waitFor(() => expect(canvas.getByTestId('log')).toHaveTextContent('kanban-only'));
    await fireEvent.keyDown(document, { code: 'KeyN' });
    await waitFor(() => expect(canvas.getByTestId('log')).toHaveTextContent('always'));
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'view.kanban': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvasElement.querySelector('[data-ready]')).toBeInTheDocument());
    await fireEvent.keyDown(document, { code: 'KeyB' });
    expect(canvas.getByTestId('log')).not.toHaveTextContent('kanban-only');
    await fireEvent.keyDown(document, { code: 'KeyN' });
    await waitFor(() => expect(canvas.getByTestId('log')).toHaveTextContent('always'));
    // Checked again once N's update has rendered, so a late B update can't slip past the first check.
    expect(canvas.getByTestId('log')).not.toHaveTextContent('kanban-only');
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
