import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AppContainer } from './AppContainer';
import { ViewOutlet } from '../Views';

// E2 (VIEWS_SPEC.md §2.6, EM9/EM10): the List / Matrix toggle in a list's title row, through the real app
// shell (a real `ThingsProvider`, the sidebar, `AppContainer`'s ⌘⌥M). `view.eisenhower` is opt-in and off
// by default, so the "on" stories pin it via `parameters.flags` (see `ThingsApp.stories.tsx`'s `Board`).

const meta: Meta<typeof AppContainer> = {
  title: 'Components/AppContainer/MatrixToggle',
  component: AppContainer,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters,
    flags: { 'view.eisenhower': true }
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

export default meta;

type Story = StoryObj<typeof AppContainer>;

function toggle(canvasElement: HTMLElement) {
  // On compact the header's copy is the visible one; the title row's is `display: none` there.
  return within(canvasElement).getByRole('radiogroup', { name: 'Show as' });
}

const matrix = (canvasElement: HTMLElement) =>
  canvasElement.querySelector('[data-testid="eisenhower-matrix"]');

function pressToggleShortcut() {
  fireEvent.keyDown(document, { code: 'KeyM', metaKey: true, altKey: true });
}

export const FlagOnListByDefault: Story = {
  play: async ({ canvasElement }) => {
    const group = toggle(canvasElement);
    expect(within(group).getByRole('radio', { name: 'List' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Matrix' })).not.toBeChecked();
    expect(matrix(canvasElement)).not.toBeInTheDocument();
    expect(canvasElement.querySelector('.c-items-list')).toBeInTheDocument();
  }
};

export const ClickMatrixReplacesTheList: Story = {
  play: async ({ canvasElement }) => {
    const group = toggle(canvasElement);
    await userEvent.click(within(group).getByRole('radio', { name: 'Matrix' }));

    await waitFor(() => expect(matrix(canvasElement)).toBeInTheDocument());
    expect(within(toggle(canvasElement)).getByRole('radio', { name: 'Matrix' })).toBeChecked();
    // Today's own items, sorted into cells: the list rows are gone.
    expect(canvasElement.querySelector('.js-item')).not.toBeInTheDocument();
    expect(
      canvasElement.querySelector('[data-testid="kanban-card-tsktaxdocs00000"]')
    ).toBeInTheDocument();
    // The tag filters stay above the grid.
    const filters = canvasElement.querySelector('.c-tags-filter');
    expect(filters).toBeInTheDocument();
    expect(
      filters!.compareDocumentPosition(matrix(canvasElement)!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    await userEvent.click(within(toggle(canvasElement)).getByRole('radio', { name: 'List' }));
    await waitFor(() => expect(matrix(canvasElement)).not.toBeInTheDocument());
    expect(canvasElement.querySelector('.c-items-list')).toBeInTheDocument();
  }
};

export const ArrowKeysMoveBetweenOptions: Story = {
  play: async ({ canvasElement }) => {
    const group = toggle(canvasElement);
    const list = within(group).getByRole('radio', { name: 'List' });
    list.focus();
    await userEvent.keyboard('{ArrowRight}');

    await waitFor(() => expect(matrix(canvasElement)).toBeInTheDocument());
    const matrixRadio = within(toggle(canvasElement)).getByRole('radio', { name: 'Matrix' });
    expect(matrixRadio).toBeChecked();
    expect(matrixRadio).toHaveFocus();

    await userEvent.keyboard('{ArrowLeft}');
    await waitFor(() => expect(matrix(canvasElement)).not.toBeInTheDocument());
  }
};

export const ShortcutTogglesTheCurrentList: Story = {
  play: async ({ canvasElement }) => {
    pressToggleShortcut();
    await waitFor(() => expect(matrix(canvasElement)).toBeInTheDocument());

    pressToggleShortcut();
    await waitFor(() => expect(matrix(canvasElement)).not.toBeInTheDocument());
  }
};

// EM10: the choice is per list. Today -> Matrix, over to Inbox (still a list), back to Today (still
// Matrix), and Inbox's own choice is untouched by all of that.
export const EachListKeepsItsOwnChoice: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    pressToggleShortcut();
    await waitFor(() => expect(matrix(canvasElement)).toBeInTheDocument());

    await userEvent.click(canvas.getByText('Inbox', { selector: '.c-sidebar-nav__text' }));
    await waitFor(() => expect(matrix(canvasElement)).not.toBeInTheDocument());
    expect(within(toggle(canvasElement)).getByRole('radio', { name: 'List' })).toBeChecked();

    await userEvent.click(canvas.getByText('Today', { selector: '.c-sidebar-nav__text' }));
    await waitFor(() => expect(matrix(canvasElement)).toBeInTheDocument());
  }
};

export const NoToggleOnLogbook: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'logbook' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('radiogroup', { name: 'Show as' })).toBeNull();
    pressToggleShortcut();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(matrix(canvasElement)).not.toBeInTheDocument();
  }
};

export const FlagOffHasNoToggleOrShortcut: Story = {
  parameters: { flags: { 'view.eisenhower': false } },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('radiogroup', { name: 'Show as' })).toBeNull();
    pressToggleShortcut();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(matrix(canvasElement)).not.toBeInTheDocument();
    expect(canvasElement.querySelector('.c-items-list')).toBeInTheDocument();
  }
};

export const MobileFlagOn: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const group = toggle(canvasElement);
    // Icon-only on compact: no visible label, the accessible name stays.
    expect(within(group).getByRole('radio', { name: 'Matrix' })).toBeInTheDocument();
    expect(getComputedStyle(group.querySelector('.c-view-switcher__label')!).display).toBe('none');

    await userEvent.click(within(group).getByRole('radio', { name: 'Matrix' }));
    await waitFor(() => expect(matrix(canvasElement)).toBeInTheDocument());
  }
};

export const MobileFlagOff: Story = {
  ...FlagOffHasNoToggleOrShortcut,
  globals: { viewport: { value: 'iphone16' } }
};

// The title row must not change height when the control appears (it is absolutely positioned in the
// regular layout).
export const ToggleDoesNotChangeTitleRowHeight: Story = {
  play: async ({ canvasElement }) => {
    const section = canvasElement.querySelector('.c-folder__title-section') as HTMLElement;
    const withToggle = section.getBoundingClientRect().height;
    const slot = section.querySelector('.c-view-switcher-slot') as HTMLElement;
    slot.style.display = 'none';
    expect(section.getBoundingClientRect().height).toBe(withToggle);
    slot.style.display = '';
  }
};
