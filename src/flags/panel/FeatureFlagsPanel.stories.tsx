import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fireEvent, within } from 'storybook/test';
import type { FlagResult } from '../evaluate';
import type { DevOverrideValue } from '../sources/devOverrides';
import { devOverrideValue } from '../sources/devOverrides';
import type { FlagKey } from '../registry';
import { FeatureFlagsPanel } from './FeatureFlagsPanel';

// FEATURE_FLAGS.md §5: "The dev panel (F3) gets stories for each source: code default, system, user
// override, dev override." Each story below pins `flags` directly (skipping `FeatureFlagsProvider`
// entirely) so the panel's own rendering — not `evaluateFlags` — is what's under test; `evaluate.test.ts`
// already covers the precedence logic itself.

const CODE_DEFAULT: Record<FlagKey, FlagResult> = {
  'view.kanban': { value: false, source: 'code' },
  'view.eisenhower': { value: false, source: 'code' },
  'item.commitments': { value: false, source: 'code' },
  'area.focus': { value: false, source: 'code' }
};

const SYSTEM_ON: Record<FlagKey, FlagResult> = {
  'view.kanban': { value: true, source: 'system' },
  'view.eisenhower': { value: false, source: 'code' },
  'item.commitments': { value: false, source: 'code' },
  'area.focus': { value: false, source: 'code' }
};

const USER_OVERRIDE: Record<FlagKey, FlagResult> = {
  'view.kanban': { value: false, source: 'user' },
  'view.eisenhower': { value: true, source: 'system' },
  'item.commitments': { value: false, source: 'code' },
  'area.focus': { value: false, source: 'code' }
};

const DEV_OVERRIDE: Record<FlagKey, FlagResult> = {
  'view.kanban': { value: true, source: 'dev' },
  'view.eisenhower': { value: false, source: 'code' },
  'item.commitments': { value: false, source: 'code' },
  'area.focus': { value: false, source: 'code' }
};

const meta: Meta<typeof FeatureFlagsPanel> = {
  title: 'Flags/FeatureFlagsPanel',
  component: FeatureFlagsPanel,
  tags: ['autodocs'],
  args: {
    flags: CODE_DEFAULT,
    getDevOverride: () => 'default',
    setDevOverride: () => {}
  }
};

export default meta;

type Story = StoryObj<typeof FeatureFlagsPanel>;

export const CodeDefault: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('feature-flag-source-view.kanban')).toHaveTextContent('code default');
    expect(canvas.getByTestId('feature-flag-value-view.kanban')).toHaveTextContent('Off');
  }
};

export const SystemDefault: Story = {
  args: { flags: SYSTEM_ON },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('feature-flag-source-view.kanban')).toHaveTextContent(
      'system default'
    );
    expect(canvas.getByTestId('feature-flag-value-view.kanban')).toHaveTextContent('On');
  }
};

export const UserOverride: Story = {
  args: { flags: USER_OVERRIDE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('feature-flag-source-view.kanban')).toHaveTextContent(
      'user override'
    );
    expect(canvas.getByTestId('feature-flag-source-view.eisenhower')).toHaveTextContent(
      'system default'
    );
  }
};

export const DevOverride: Story = {
  args: {
    flags: DEV_OVERRIDE,
    getDevOverride: key => (key === 'view.kanban' ? 'on' : 'default')
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('feature-flag-source-view.kanban')).toHaveTextContent('dev override');
    const group = canvas.getByRole('group', { name: 'view.kanban dev override' });
    expect(within(group).getByText('On')).toHaveAttribute('aria-pressed', 'true');
  }
};

// A stateful wrapper so the override control's own set/get round-trip (not just the callback firing) is
// exercised — clicking "On" then re-reading `getDevOverride` must reflect the click, the way `FlagsRoot`'s
// real state does.
function StatefulPanel() {
  const [overrides, setOverrides] = useState<Partial<Record<FlagKey, DevOverrideValue>>>({});
  return (
    <FeatureFlagsPanel
      flags={CODE_DEFAULT}
      getDevOverride={key => overrides[key] ?? devOverrideValue({}, key)}
      setDevOverride={(key, value) => setOverrides(prev => ({ ...prev, [key]: value }))}
    />
  );
}

export const TogglingDevOverridePersistsInControl: Story = {
  render: () => <StatefulPanel />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvas.getByRole('group', { name: 'view.kanban dev override' });
    await fireEvent.click(within(group).getByText('On'));
    expect(within(group).getByText('On')).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByText('Default')).toHaveAttribute('aria-pressed', 'false');
  }
};

export const CodeDefaultMobile: Story = {
  ...CodeDefault,
  globals: { viewport: { value: 'iphone16' } }
};
