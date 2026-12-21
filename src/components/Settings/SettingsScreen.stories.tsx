import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { FlagKey } from '../../flags/registry';
import type { Weekday } from '../../models/types';
import { AccountSettings } from './AccountSettings';
import { GeneralSettings } from './GeneralSettings';
import { SettingsScreen } from './SettingsScreen';
import type { UrgencyWindow } from '../../models/types';
import { UrgencyWindowPicker } from './UrgencyWindowPicker';
import { WaysOfWorking, type WaysOfWorkingFlag } from './WaysOfWorking';

// The Settings screen (F7 shell; PREFERENCES.md §3.1/§3.2, roadmap P1): General, Ways of working
// (with the Matrix card's "Urgent means" picker) and Account. Values are held in local state here, where the
// app's `SettingsContent` reads and writes the store (P3). `SettingsSample` assembles the sections the way
// `SettingsContent` does, minus the live flag source. Areas (AF5) sits second when `area.focus` is on; its stories are in `AreasSettings.stories.tsx`.
// Rendered in the app's `ModalDialog` (centered on desktop, a full-height `Sheet` on compact); the
// Mobile stories set the iPhone viewport.

const KANBAN: WaysOfWorkingFlag = {
  key: 'view.kanban' as FlagKey,
  title: 'Board view',
  details: 'See your to-dos as columns you drag between, instead of one long list.',
  value: false,
  hasOverride: false
};

const MATRIX: WaysOfWorkingFlag = {
  key: 'view.eisenhower' as FlagKey,
  title: 'Priority matrix',
  details: 'Sort your to-dos into a grid by urgency and importance.',
  value: false,
  hasOverride: false
};

interface SettingsSampleProps {
  initialSectionId?: string;
  matrixOn?: boolean;
  /** Disables the flag switches, as offline does; preference controls stay enabled. */
  offline?: boolean;
  accountMode?: 'pocketbase' | 'local';
  onChangeWeekStartsOn?(day: Weekday): void;
  onChangeUrgencyWindow?(value: UrgencyWindow): void;
  onLogout?(): void;
  onLogoutAndErase?(): void;
  onExport?(): void;
}

function SettingsSample({
  initialSectionId,
  matrixOn = false,
  offline,
  accountMode = 'pocketbase',
  onChangeWeekStartsOn,
  onChangeUrgencyWindow,
  onLogout,
  onLogoutAndErase,
  onExport
}: SettingsSampleProps) {
  const [weekStartsOn, setWeekStartsOn] = useState<Weekday>(1);
  const [urgencyWindow, setUrgencyWindow] = useState<UrgencyWindow>(1);
  const [matrix, setMatrix] = useState(matrixOn);

  return (
    <SettingsScreen
      initialSectionId={initialSectionId}
      sections={[
        {
          id: 'general',
          label: 'General',
          content: (
            <GeneralSettings
              weekStartsOn={weekStartsOn}
              onChangeWeekStartsOn={day => {
                setWeekStartsOn(day);
                onChangeWeekStartsOn?.(day);
              }}
            />
          )
        },
        {
          id: 'ways-of-working',
          label: 'Ways of working',
          content: (
            <WaysOfWorking
              flags={[KANBAN, { ...MATRIX, value: matrix, hasOverride: matrix }]}
              onToggle={(key, enabled) => {
                if (key === MATRIX.key) setMatrix(enabled);
              }}
              onUseDefault={() => setMatrix(false)}
              disabled={offline}
              settings={{
                'view.eisenhower': (
                  <UrgencyWindowPicker
                    value={urgencyWindow}
                    onChange={value => {
                      setUrgencyWindow(value);
                      onChangeUrgencyWindow?.(value);
                    }}
                  />
                )
              }}
            />
          )
        },
        {
          id: 'account',
          label: 'Account',
          content: (
            <AccountSettings
              mode={accountMode}
              onLogout={onLogout ?? (() => {})}
              onLogoutAndErase={onLogoutAndErase ?? (() => {})}
              onExport={onExport ?? (() => {})}
            />
          )
        }
      ]}
    />
  );
}

const meta: Meta<typeof SettingsSample> = {
  title: 'Settings/SettingsScreen',
  component: SettingsSample,
  tags: ['autodocs'],
  args: {
    onChangeWeekStartsOn: fn(),
    onChangeUrgencyWindow: fn(),
    onLogout: fn(),
    onLogoutAndErase: fn(),
    onExport: fn()
  }
};

export default meta;

type Story = StoryObj<typeof SettingsSample>;

const MOBILE = { viewport: { value: 'iphone16' } };

export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const nav = canvas.getByRole('navigation', { name: 'Settings sections' });
    // Section order (PR6): General, Ways of working, Account (Areas, second, is behind `area.focus` and has its own stories).
    expect(
      within(nav)
        .getAllByRole('button')
        .map(b => b.textContent)
    ).toEqual(['General', 'Ways of working', 'Account']);
    const select = canvas.getByLabelText('Week starts on');
    expect(select).toHaveValue('1');
    expect(within(select).getAllByRole('option')[0]).toHaveTextContent('Monday');
    expect(canvas.getByText(/Sets the first day of the calendar/)).toBeInTheDocument();

    await userEvent.selectOptions(select, 'Sunday');
    expect(args.onChangeWeekStartsOn).toHaveBeenCalledWith(0);
    expect(select).toHaveValue('0');
  }
};

export const Mobile: Story = { ...Default, globals: MOBILE };

export const General: Story = { args: { initialSectionId: 'general' }, play: Default.play };

export const GeneralMobile: Story = { ...General, globals: MOBILE };

export const WaysOfWorkingSection: Story = {
  args: { initialSectionId: 'ways-of-working' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Board view')).toBeInTheDocument();
    expect(canvas.queryByLabelText('Urgent means')).not.toBeInTheDocument();
  }
};

export const WaysOfWorkingMobile: Story = { ...WaysOfWorkingSection, globals: MOBILE };

export const MatrixOn: Story = {
  args: { initialSectionId: 'ways-of-working', matrixOn: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const picker = canvas.getByLabelText('Urgent means');
    expect(picker).toBeEnabled();
    expect(picker).toHaveValue('1');
    expect(
      within(picker)
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(['Due today', 'Within 2 days', 'Within 3 days', 'Within 7 days']);
    await userEvent.selectOptions(picker, 'Within 7 days');
    expect(args.onChangeUrgencyWindow).toHaveBeenCalledWith(7);
  }
};

export const MatrixOnMobile: Story = { ...MatrixOn, globals: MOBILE };

export const MatrixOff: Story = {
  args: { initialSectionId: 'ways-of-working', matrixOn: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByLabelText('Urgent means')).not.toBeInTheDocument();
    // Switching Matrix on shows the picker; off hides it again (PR9).
    const toggle = canvas
      .getByTestId('ways-of-working-switch-view.eisenhower')
      .querySelector('input')!;
    await userEvent.click(toggle);
    expect(canvas.getByLabelText('Urgent means')).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(canvas.queryByLabelText('Urgent means')).not.toBeInTheDocument();
  }
};

export const MatrixOffMobile: Story = { ...MatrixOff, globals: MOBILE };

export const Account: Story = {
  args: { initialSectionId: 'account' },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Log out and erase' })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Export my data' }));
    expect(args.onExport).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole('button', { name: 'Log out' }));
    expect(args.onLogout).toHaveBeenCalled();
  }
};

export const AccountMobile: Story = { ...Account, globals: MOBILE };

export const AccountLocalMode: Story = {
  args: { initialSectionId: 'account', accountMode: 'local' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('button', { name: 'Export my data' })).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Log out and erase' })).not.toBeInTheDocument();
  }
};

export const AccountLocalModeMobile: Story = { ...AccountLocalMode, globals: MOBILE };

export const Offline: Story = {
  args: { initialSectionId: 'ways-of-working', matrixOn: true, offline: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    // Flag switches are disabled; the preference controls are not (PR2).
    const toggle = canvas
      .getByTestId('ways-of-working-switch-view.eisenhower')
      .querySelector('input');
    expect(toggle).toBeDisabled();
    const picker = canvas.getByLabelText('Urgent means');
    expect(picker).toBeEnabled();
    await userEvent.selectOptions(picker, 'Within 3 days');
    expect(args.onChangeUrgencyWindow).toHaveBeenCalledWith(3);

    await userEvent.click(
      within(canvas.getByRole('navigation', { name: 'Settings sections' })).getByText('General')
    );
    expect(canvas.getByLabelText('Week starts on')).toBeEnabled();
  }
};

export const OfflineMobile: Story = { ...Offline, globals: MOBILE };
