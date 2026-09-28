import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { BoardView } from './BoardView';

// K1 (VIEWS_SPEC.md §1.6, KB3/KB4): the Kanban board's own view/sidebar item, rendered directly (flag
// gating happens one level up, in `ViewOutlet`'s `GuardedView` — see `ViewOutlet.tsx`).
const meta: Meta<typeof BoardView> = {
  title: 'Views/BoardView',
  component: BoardView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'board' } satisfies ThingsStoryParameters,
    flags: { 'view.kanban': true }
  }
};

export default meta;

type Story = StoryObj<typeof BoardView>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // `.c-folder__title-text` renders the literal `folder` string ('board'); `text-transform:
    // capitalize` (folder.css) is what makes it read "Board" visually.
    expect(canvas.getByText('board')).toBeInTheDocument();
    expect(canvas.getByTestId('kanban-column-today')).toBeInTheDocument();
    expect(canvas.getByTestId('kanban-column-done')).toBeInTheDocument();
  }
};

export const Mobile: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('tablist', { name: 'Board columns' })).toBeInTheDocument();
  }
};
