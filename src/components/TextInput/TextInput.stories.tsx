import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { TextInput } from './TextInput';

const meta: Meta<typeof TextInput> = {
  title: 'Components/TextInput',
  component: TextInput,
  tags: ['autodocs'],
  args: {
    value: '',
    placeholder: 'New to-do',
    className: 'c-item__input',
    update: fn(),
    enter: fn(),
    escapePress: fn()
  },
  render: args => {
    const [value, setValue] = useState(args.value);
    return (
      <TextInput
        {...args}
        value={value}
        update={next => {
          setValue(next);
          args.update?.(next);
        }}
      />
    );
  }
};

export default meta;

type Story = StoryObj<typeof TextInput>;

export const Default: Story = {};

export const WithValue: Story = {
  args: { value: 'Buy groceries' }
};

export const EmptyWithPlaceholder: Story = {
  args: { value: '', placeholder: 'To-do name' }
};

export const AutoresizeDisabled: Story = {
  args: { value: 'Fixed width input', autoresize: false, style: { width: 240 } }
};
