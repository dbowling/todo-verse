import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { MatrixView } from './MatrixView';

// E2 (VIEWS_SPEC.md §2.6, EM11): the Matrix sidebar item's own view, rendered directly (flag gating
// happens one level up, in `ViewOutlet`'s `GuardedView`).
const meta: Meta<typeof MatrixView> = {
  title: 'Views/MatrixView',
  component: MatrixView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'matrix' } satisfies ThingsStoryParameters,
    flags: { 'view.eisenhower': true, 'item.commitments': true }
  }
};

export default meta;

type Story = StoryObj<typeof MatrixView>;

const card = (canvasElement: HTMLElement, id: string) =>
  canvasElement.querySelector(`[data-testid="kanban-card-${id}"]`);

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // `.c-folder__title-text` renders the literal `folder` string; `text-transform: capitalize`
    // (folder.css) makes it read "Matrix".
    expect(canvas.getByText('matrix')).toBeInTheDocument();
    expect(canvas.getByTestId('eisenhower-matrix')).toBeInTheDocument();
    expect(
      within(canvas.getByRole('radiogroup', { name: 'Schedule' })).getByRole('radio', {
        name: 'All active'
      })
    ).toBeChecked();
    expect(
      within(canvas.getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { name: 'Both' })
    ).toBeChecked();
    // "All active": a Someday task and an Inbox task both show.
    expect(card(canvasElement, 'tsklearnguitar0')).toBeInTheDocument();
    expect(card(canvasElement, 'tskreplysarah00')).toBeInTheDocument();
  }
};

export const ScheduleChipNarrows: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(card(canvasElement, 'tskreplysarah00')).toBeInTheDocument();

    await userEvent.click(
      within(canvas.getByRole('radiogroup', { name: 'Schedule' })).getByRole('radio', {
        name: 'Someday'
      })
    );

    await waitFor(() => expect(card(canvasElement, 'tskreplysarah00')).not.toBeInTheDocument());
    expect(card(canvasElement, 'tsklearnguitar0')).toBeInTheDocument();
    expect(
      within(canvas.getByRole('radiogroup', { name: 'Schedule' })).getByRole('radio', {
        name: 'Someday'
      })
    ).toBeChecked();
  }
};

export const KindProjectsHidesTasks: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(card(canvasElement, 'tskstandup00000')).toBeInTheDocument();

    await userEvent.click(
      within(canvas.getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', {
        name: 'Projects'
      })
    );

    await waitFor(() => expect(card(canvasElement, 'tskstandup00000')).not.toBeInTheDocument());
    expect(card(canvasElement, 'prjwebsite00000')).toBeInTheDocument();
    expect(canvasElement.querySelectorAll('.c-kanban-card--task')).toHaveLength(0);
  }
};

export const ProjectPickerNarrows: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const picker = canvas.getByRole('combobox');

    await userEvent.selectOptions(picker, 'prjwebsite00000');
    await waitFor(() => expect(card(canvasElement, 'tskstandup00000')).not.toBeInTheDocument());
    expect(card(canvasElement, 'tskwireframes00')).toBeInTheDocument();
    // A project is not "in" a project, so none show while one is picked.
    expect(card(canvasElement, 'prjwebsite00000')).not.toBeInTheDocument();

    await userEvent.selectOptions(picker, 'none');
    await waitFor(() => expect(card(canvasElement, 'tskstandup00000')).toBeInTheDocument());
    expect(card(canvasElement, 'tskwireframes00')).not.toBeInTheDocument();
  }
};

export const TagFilterNarrows: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(card(canvasElement, 'tskreplysarah00')).toBeInTheDocument();

    const workTag = await waitFor(() => {
      const element = canvasElement.querySelector('[data-test-tags-filter-item="tagwork00000000"]');
      if (!element) {
        throw new Error('tags filter not rendered yet');
      }
      return element;
    });
    await userEvent.click(workTag);

    await waitFor(() => {
      expect(canvasElement.querySelectorAll('.c-kanban-card').length).toBeGreaterThan(0);
      expect(canvas.queryByText('Buy Mom’s birthday gift')).not.toBeInTheDocument();
    });
    const names = Array.from(canvasElement.querySelectorAll('.c-kanban-card__title')).map(
      element => element.textContent
    );
    expect(names).toContain("Reply to Sarah's email");
    expect(names).not.toContain("Buy Mom's birthday gift");
  }
};

export const Mobile: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('eisenhower-matrix')).toBeInTheDocument();
    expect(canvas.getByRole('radiogroup', { name: 'Schedule' })).toBeInTheDocument();
    // Never widens the page.
    const doc = canvasElement.ownerDocument;
    const scrollingElement = doc.scrollingElement ?? doc.documentElement;
    expect(scrollingElement.scrollWidth).toBeLessThanOrEqual(scrollingElement.clientWidth);
  }
};
