import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { TextArea } from './TextArea';

const meta: Meta<typeof TextArea> = {
  title: 'Components/TextArea',
  component: TextArea,
  tags: ['autodocs'],
  args: {
    value: '',
    placeholder: 'Notes',
    className: 'c-item-form__notes',
    update: fn(),
    escapePress: fn()
  },
  render: args => {
    const [value, setValue] = useState(args.value);
    return (
      <TextArea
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

type Story = StoryObj<typeof TextArea>;

export const Default: Story = {};

export const WithValue: Story = {
  args: { value: 'Flights, JR pass, and a rough itinerary for Tokyo/Kyoto/Osaka.' }
};

export const MultilineWithMaxRows: Story = {
  args: {
    value: 'Line one\nLine two\nLine three\nLine four\nLine five\nLine six',
    maxRows: 4
  }
};
