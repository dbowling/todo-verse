import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import type { FlagKey } from '../../flags/registry';
import { SettingsScreen } from './SettingsScreen';
import { WaysOfWorking, type WaysOfWorkingFlag } from './WaysOfWorking';

// F7: the Settings screen shell, reached from a gear at the bottom of the sidebar (`AppContainer`) and
// rendered inside the app's existing `ModalDialog` (centered on desktop, a full-height `Sheet` on
// compact — see `ModalDialog.stories.tsx`'s own `Compact` story for that half). Ships with a single
// section here; Epic P's task P1 adds General/Matrix/Account alongside it, at which point the section
// nav below stops being hidden.

const SAMPLE_FLAGS: WaysOfWorkingFlag[] = [
  {
    key: 'view.kanban' as FlagKey,
    title: 'Board view',
    details: 'See your to-dos as columns you drag between, instead of one long list.',
    value: false,
    hasOverride: false
  },
  {
    key: 'view.eisenhower' as FlagKey,
    title: 'Priority matrix',
    details: 'Sort your to-dos into a grid by urgency and importance.',
    value: false,
    hasOverride: false
  }
];

const meta: Meta<typeof SettingsScreen> = {
  title: 'Settings/SettingsScreen',
  component: SettingsScreen,
  tags: ['autodocs'],
  args: {
    sections: [
      {
        id: 'ways-of-working',
        label: 'Ways of working',
        content: <WaysOfWorking flags={SAMPLE_FLAGS} onToggle={fn()} onUseDefault={fn()} />
      }
    ]
  }
};

export default meta;

type Story = StoryObj<typeof SettingsScreen>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Board view')).toBeInTheDocument();
    // A single section: no nav to switch between yet (P1 adds more).
    expect(canvas.queryByRole('navigation')).not.toBeInTheDocument();
  }
};

export const MultipleSections: Story = {
  args: {
    sections: [
      {
        id: 'ways-of-working',
        label: 'Ways of working',
        content: <WaysOfWorking flags={SAMPLE_FLAGS} onToggle={fn()} onUseDefault={fn()} />
      },
      { id: 'general', label: 'General', content: <p>General settings go here (Epic P).</p> }
    ]
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nav = canvas.getByRole('navigation', { name: 'Settings sections' });
    expect(within(nav).getByText('General')).toBeInTheDocument();
    expect(canvas.getByText('Board view')).toBeInTheDocument();

    await within(nav).getByText('General').click();
    expect(canvas.getByText('General settings go here (Epic P).')).toBeInTheDocument();
  }
};

export const Mobile: Story = {
  ...Default,
  globals: { viewport: { value: 'iphone16' } }
};
