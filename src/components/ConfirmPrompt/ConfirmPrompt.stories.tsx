import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test';
import { ModalHost } from '../../test/ModalHost';
import { useModal } from '../../state';
import { ConfirmPrompt } from './ConfirmPrompt';

// No Ember original, new for the sidebar/tag drop targets.

const meta: Meta<typeof ConfirmPrompt> = {
  title: 'Components/ConfirmPrompt',
  component: ConfirmPrompt,
  tags: ['autodocs'],
  args: {
    message: "Move 'Buy milk' to Trash?",
    confirmLabel: 'Move to Trash',
    onConfirm: fn(),
    onCancel: fn()
  }
};

export default meta;

type Story = StoryObj<typeof ConfirmPrompt>;

export const Default: Story = {};

export const Danger: Story = {
  args: {
    tone: 'danger'
  }
};

export const WithASecondaryAction: Story = {
  args: {
    message: "Uncommit 'Buy milk'. Also remove its deadline?",
    confirmLabel: 'Keep deadline',
    secondaryLabel: 'Remove deadline',
    onSecondary: fn()
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    // Cancel, the secondary action, then the primary (focused) one.
    const labels = canvas.getAllByRole('button').map(button => button.textContent);
    expect(labels).toEqual(['Cancel', 'Remove deadline', 'Keep deadline']);
    await waitFor(() => expect(canvas.getByText('Keep deadline')).toHaveFocus());
    fireEvent.click(canvas.getByText('Remove deadline'));
    await waitFor(() => expect(args.onSecondary).toHaveBeenCalled());
    expect(args.onConfirm).not.toHaveBeenCalled();
    expect(args.onCancel).not.toHaveBeenCalled();
  }
};

export const ConfirmCallsOnConfirm: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    fireEvent.click(canvas.getByText('Move to Trash'));
    await waitFor(() => expect(args.onConfirm).toHaveBeenCalled());
    expect(args.onCancel).not.toHaveBeenCalled();
  }
};

export const CancelCallsOnCancel: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    fireEvent.click(canvas.getByText('Cancel'));
    await waitFor(() => expect(args.onCancel).toHaveBeenCalled());
    expect(args.onConfirm).not.toHaveBeenCalled();
  }
};

// Rendered the way `AppContainer` actually uses it: as a `ModalDialog` body opened via
// `useModal().openModal`.
function OpenInModalHarness(): ReactElement {
  const { openModal } = useModal();
  return (
    <button
      onClick={() =>
        openModal({
          title: 'Trash',
          body: (
            <ConfirmPrompt
              message="Move 'Buy milk' to Trash?"
              confirmLabel="Move to Trash"
              tone="danger"
              onConfirm={fn()}
              onCancel={fn()}
            />
          )
        })
      }
    >
      Open
    </button>
  );
}

export const InModal: StoryObj = {
  render: () => (
    <ModalHost>
      <OpenInModalHarness />
    </ModalHost>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.click(canvas.getByText('Open'));

    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => expect(body.getByText("Move 'Buy milk' to Trash?")).toBeInTheDocument());
  }
};
