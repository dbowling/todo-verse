import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { NewAreaPrompt } from './NewAreaPrompt';

// AF4 (AREAS_AND_OKRS.md §3.5): the body of the "New Area" dialog. No Ember original.

const meta: Meta<typeof NewAreaPrompt> = {
  title: 'Components/NewAreaPrompt',
  component: NewAreaPrompt,
  tags: ['autodocs'],
  args: { onCreate: fn(), onCancel: fn() }
};

export default meta;

type Story = StoryObj<typeof NewAreaPrompt>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByRole('textbox', { name: 'Area name' })).toHaveFocus();
  }
};

export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};

export const EnterCreatesWithTheTrimmedName: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.type(within(canvasElement).getByRole('textbox'), '  Health  {Enter}');
    expect(args.onCreate).toHaveBeenCalledWith('Health');
    expect(args.onCancel).not.toHaveBeenCalled();
  }
};

export const EscapeCancels: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.type(within(canvasElement).getByRole('textbox'), 'Health{Escape}');
    expect(args.onCancel).toHaveBeenCalled();
    expect(args.onCreate).not.toHaveBeenCalled();
  }
};

export const EmptyNameCancels: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.type(within(canvasElement).getByRole('textbox'), '   {Enter}');
    expect(args.onCancel).toHaveBeenCalled();
    expect(args.onCreate).not.toHaveBeenCalled();
  }
};
