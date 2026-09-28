import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AppContainer } from './AppContainer';
import { ViewOutlet } from '../Views';

// KB17 (VIEWS_SPEC.md §1.10): the I/T/U/A/S/D move-selection shortcuts, exercised through the real app
// shell — a real `ThingsProvider` store and `AppContainer`'s existing `resolveDrop`/`executeDrop` wiring
// (`AppContainer.DragDrop.stories.tsx`/`AppContainer.BoardDragDrop.stories.tsx` have the drag-and-drop
// equivalents; these are the keyboard ones).

const meta: Meta<typeof AppContainer> = {
  title: 'Components/AppContainer/MoveKeys',
  component: AppContainer,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

export default meta;

type Story = StoryObj<typeof AppContainer>;

// KB17: selecting a Today row and pressing "a" moves it to Anytime, the same effect a sidebar/board drop
// there would have.
export const SelectedRowMovesToAnytimeWithA: Story = {
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector('[data-item-id="tskstandup00000"]') as HTMLElement;
    fireEvent.mouseDown(row);
    await waitFor(() => expect(row).toHaveClass('is-selected'));

    await userEvent.keyboard('a');

    await waitFor(() =>
      expect(
        canvasElement.querySelector('[data-item-id="tskstandup00000"]')
      ).not.toBeInTheDocument()
    );
  }
};

// KB17/KB18: a selected board card responds to the same keys — "d" asks to confirm (Done is the Logbook
// drop), and, once that's cancelled, "u" opens the When dialog (Upcoming).
export const SelectedBoardCardRespondsToDAndU: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'board' } satisfies ThingsStoryParameters,
    flags: { 'view.kanban': true }
  },
  play: async ({ canvasElement }) => {
    const cardInner = await waitFor(() =>
      canvasElement.querySelector('[data-testid="kanban-card-tskreadhabits00"]')
    );
    const card = cardInner!.closest('.c-kanban-card-wrap') as HTMLElement;
    fireEvent.mouseDown(card);
    await waitFor(() => expect(card).toHaveClass('is-selected'));

    const body = within(canvasElement.ownerDocument.body);

    await userEvent.keyboard('d');
    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('.c-confirm__message')).toBeInTheDocument()
    );
    fireEvent.click(body.getByText('Cancel'));
    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('.c-dialog')).not.toBeInTheDocument()
    );

    await userEvent.keyboard('u');
    await body.findByText('Upcoming', { selector: '.c-dialog__title' });
  }
};

// KB17: typing a letter into a focused text field (a task's title, mid-edit) must never trigger a move —
// `isTypingTarget` gates every move key on this. `tskreadhabits00` is Anytime, so if "t" leaked through
// as the move-to-Today shortcut instead of being typed, it would vanish from this list.
export const TypingInATaskTitleDoesNotMoveAnything: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'anytime' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector('[data-item-id="tskreadhabits00"]') as HTMLElement;
    fireEvent.mouseDown(row);
    await waitFor(() => expect(row).toHaveClass('is-selected'));
    fireEvent.doubleClick(row);

    const titleInput = await waitFor(() => {
      const input = canvasElement.querySelector('[data-test-task-name-input]');
      expect(input).toBeInTheDocument();
      return input as HTMLElement;
    });

    await userEvent.type(titleInput, 't');

    await waitFor(() =>
      expect(canvasElement.querySelector('[data-item-id="tskreadhabits00"]')).toBeInTheDocument()
    );
    expect((titleInput as HTMLInputElement).value).toContain('t');
  }
};
