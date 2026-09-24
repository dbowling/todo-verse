import type { Meta, StoryObj } from '@storybook/react-vite';
import { addDays } from 'date-fns';
import { fn } from 'storybook/test';
import { useState } from 'react';
import { Calendar } from './Calendar';

const meta: Meta<typeof Calendar> = {
  title: 'Components/Calendar',
  component: Calendar,
  tags: ['autodocs'],
  args: {
    selected: null,
    onSelect: fn()
  }
};

export default meta;

type Story = StoryObj<typeof Calendar>;

export const Default: Story = {};

export const WithSelection: Story = {
  args: {
    selected: addDays(new Date(), 3)
  }
};

export const WithMinDate: Story = {
  args: {
    selected: null,
    minDate: new Date()
  }
};

export const Interactive: Story = {
  render: function InteractiveCalendar() {
    const [selected, setSelected] = useState<Date | null>(null);
    return <Calendar selected={selected} onSelect={setSelected} />;
  }
};

// MOBILE_SPEC.md §5.7: day cells are at least 40x40px and the grid fills the sheet width on compact.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
