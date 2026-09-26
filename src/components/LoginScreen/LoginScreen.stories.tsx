import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import { LoginScreen } from './LoginScreen';

// No Ember original — new for Toverse's B6. See `LoginScreen.tsx`'s module doc.

const meta: Meta<typeof LoginScreen> = {
  title: 'Components/LoginScreen',
  component: LoginScreen,
  tags: ['autodocs'],
  args: {
    onSubmit: fn()
  }
};

export default meta;

type Story = StoryObj<typeof LoginScreen>;

export const Default: Story = {};

// A rejected `onSubmit` shows its message inline and re-enables the form.
export const Error: Story = {
  args: {
    onSubmit: fn(async () => {
      throw new globalThis.Error('Invalid email or password.');
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await fireEvent.change(canvas.getByLabelText('Email'), {
      target: { value: 'dev@toverse.test' }
    });
    await fireEvent.change(canvas.getByLabelText('Password'), {
      target: { value: 'wrong-password' }
    });
    await fireEvent.click(canvas.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(canvas.getByRole('alert')).toHaveTextContent('Invalid email or password.');
    });
    expect(canvas.getByRole('button', { name: 'Sign in' })).not.toBeDisabled();
  }
};

// `onSubmit` never resolves — shows the busy state (disabled fields, "Signing in…") indefinitely.
export const Busy: Story = {
  args: {
    onSubmit: fn(() => new Promise<void>(() => {}))
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await fireEvent.change(canvas.getByLabelText('Email'), {
      target: { value: 'dev@toverse.test' }
    });
    await fireEvent.change(canvas.getByLabelText('Password'), {
      target: { value: 'toverse-dev-password' }
    });
    await fireEvent.click(canvas.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(canvas.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
    });
    expect(canvas.getByLabelText('Email')).toBeDisabled();
    expect(canvas.getByLabelText('Password')).toBeDisabled();
  }
};

// Enter in the password field submits the form (native `<form>` behavior — no keydown handler needed),
// keyboard-friendly per MOBILE_SPEC/CONVERSION_SPEC's "keyboard-friendly" decision for B6.
export const EnterSubmits: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Email'), 'dev@toverse.test');
    await userEvent.type(canvas.getByLabelText('Password'), 'toverse-dev-password{Enter}');

    await waitFor(() => {
      expect(args.onSubmit).toHaveBeenCalledWith('dev@toverse.test', 'toverse-dev-password');
    });
  }
};

// MOBILE_SPEC.md §6 / CONVERSION_SPEC.md: mobile variant.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
