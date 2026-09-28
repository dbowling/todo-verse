import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test';
import { useToast } from '../../state';
import { ToastHost } from '../../test/ToastHost';
import { Toast } from './Toast';

// No Ember original, new for the sidebar/tag drop targets (WP2).

const meta: Meta<typeof Toast> = {
  title: 'Components/Toast',
  component: Toast,
  tags: ['autodocs'],
  args: {
    message: 'That project is no longer available',
    onDismiss: fn()
  }
};

export default meta;

type Story = StoryObj<typeof Toast>;

export const Default: Story = {};

export const Info: Story = {
  args: {
    tone: 'info',
    message: 'Sync finished'
  }
};

export const LongMessage: Story = {
  args: {
    message:
      "Projects can't be moved into a project. Nothing was moved. Try dragging just the to-dos instead."
  }
};

// MOBILE_SPEC.md §6 / CONVERSION_SPEC.md: mobile variant.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};

export const AutoDismisses: Story = {
  args: {
    duration: 30
  },
  play: async ({ args }) => {
    await waitFor(() => expect(args.onDismiss).toHaveBeenCalled());
  }
};

export const DismissButton: Story = {
  play: async ({ canvasElement, args }) => {
    const body = within(canvasElement.ownerDocument.body);
    fireEvent.click(await body.findByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(args.onDismiss).toHaveBeenCalled());
  }
};

// Exercises the real `useToast()`/`ToastHost` wiring: a second `showToast` call replaces the first
// toast outright rather than queuing it — only one toast is ever visible at a time.
function ReplaceHarness() {
  const { showToast } = useToast();
  return (
    <div>
      <button onClick={() => showToast('First warning')}>Show first</button>
      <button onClick={() => showToast('Second warning', { tone: 'info' })}>Show second</button>
    </div>
  );
}

export const ShowToastReplacesPrevious: StoryObj = {
  render: () => (
    <ToastHost>
      <ReplaceHarness />
    </ToastHost>
  ),
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    fireEvent.click(canvas.getByText('Show first'));
    await waitFor(() => expect(body.getByText('First warning')).toBeInTheDocument());

    fireEvent.click(canvas.getByText('Show second'));
    await waitFor(() => expect(body.getByText('Second warning')).toBeInTheDocument());
    // The replaced toast plays its exit animation before unmounting (`AnimatePresence`), so give it a
    // moment to finish rather than asserting its absence immediately.
    await waitFor(() => expect(body.queryByText('First warning')).not.toBeInTheDocument());
  }
};
