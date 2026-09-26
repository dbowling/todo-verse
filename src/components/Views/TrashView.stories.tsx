import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import { tap } from '../../test/touch';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { TrashView } from './TrashView';

const meta: Meta<typeof TrashView> = {
  title: 'Views/TrashView',
  component: TrashView,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData, initialView: 'trash' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof TrashView>;

export const Default: Story = {};

export const Empty: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, tasks: [], projects: [] },
      initialView: 'trash'
    } satisfies ThingsStoryParameters
  }
};

// MOBILE_SPEC.md §5.7/§7 (batch d): the "Empty Trash" confirmation moves to a `Sheet` on compact — a
// destructive, full-width button.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    const trigger = await canvas.findByText('Empty Trash');
    tap(trigger);

    const dialog = await body.findByRole('dialog');
    const view = canvasElement.ownerDocument.defaultView!;
    // The sheet slides up from `translateY(100%)` (Sheet.tsx's `sheetSlide` variant); wait for that
    // entrance to settle before measuring, rather than assuming it's already applied.
    await waitFor(() =>
      expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0)
    );
    expect(
      await body.findByText('Are you sure you want to remove the items in the Trash permanently?')
    ).toBeInTheDocument();
  }
};
