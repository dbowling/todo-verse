import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement } from 'react';
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test';
import { ModalHost } from '../../test/ModalHost';
import { useModal } from '../../state';
import { ConfirmPrompt } from './ConfirmPrompt';

// No Ember original, new for the sidebar/tag drop targets (WP2).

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
