import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { tap } from '../../test/touch';
import { AppContainer } from './AppContainer';
import { ViewOutlet } from '../Views';

const meta: Meta<typeof AppContainer> = {
  title: 'Components/AppContainer',
  component: AppContainer,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof AppContainer>;

export const Default: Story = {
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

export const TodayView: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

// MOBILE_SPEC.md §4 (compact shell: main only, `AppHeader` on top, sidebar in `Drawer`) and §6, touch
// interaction test #3: the menu button opens the drawer, and tapping a view closes it and navigates.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    // The compact shell shows the AppHeader's menu button instead of the sidebar.
    const menuButton = await canvas.findByRole('button', { name: 'Menu' });
    expect(canvas.queryByText('Inbox')).not.toBeInTheDocument();

    // Tapping it opens the drawer (portaled to document.body) with the sidebar nav inside.
    tap(menuButton);
    const todayLink = await body.findByText('Today');
    expect(todayLink).toBeInTheDocument();

    // Tapping a view in the drawer closes it and navigates.
    tap(todayLink);
    await expect(body.queryByText('Today')).not.toBeInTheDocument();

    const headerTitle = canvasElement.querySelector('.c-app-header__title');
    expect(headerTitle?.textContent).toBe('today');
  }
};
