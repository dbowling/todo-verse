import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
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

    // Tapping a view in the drawer closes it and navigates. The drawer's exit is an
    // `AnimatePresence`-driven `m.div` (M3), so it unmounts a frame after `onClose()` runs rather than
    // synchronously — wait for it instead of asserting immediately.
    tap(todayLink);
    await waitFor(() => expect(body.queryByText('Today')).not.toBeInTheDocument());

    const headerTitle = canvasElement.querySelector('.c-app-header__title');
    expect(headerTitle?.textContent).toBe('today');
  }
};

// MOBILE_SPEC.md §5.2 and §6 touch interaction test #2: Select -> tap two items -> the actions bar
// shows "2 selected" -> Done clears the selection and exits the mode.
export const CompactSelectionMode: Story = {
  globals: { viewport: { value: 'iphone16' } },
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // Not in selection mode yet: only "Select" is offered.
    const selectButton = await canvas.findByText('Select');
    tap(selectButton);

    // Selection mode entered: the header now offers "Select All" and "Done", and no items are selected
    // yet, so the actions bar isn't shown.
    await canvas.findByText('Select All');
    expect(canvas.queryByText(/selected/)).not.toBeInTheDocument();

    const items = canvasElement.querySelectorAll<HTMLElement>('.js-item');
    expect(items.length).toBeGreaterThanOrEqual(2);

    tap(items[0]);
    tap(items[1]);

    expect(await canvas.findByText('2 selected')).toBeInTheDocument();

    const doneButton = canvasElement.querySelector('[data-test-selection-done]') as HTMLElement;
    tap(doneButton);

    // Track M (M2): the actions bar exits via `AnimatePresence`, so it unmounts a frame after "Done".
    await waitFor(() => expect(canvas.queryByText('2 selected')).not.toBeInTheDocument());
    expect(canvas.queryByText('Select All')).not.toBeInTheDocument();
    expect(await canvas.findByText('Select')).toBeInTheDocument();
  }
};
