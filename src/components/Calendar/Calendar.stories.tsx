import type { Meta, StoryObj } from '@storybook/react-vite';
import { addDays } from 'date-fns';
import { expect, fn, userEvent, waitFor } from 'storybook/test';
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

// KB20 (VIEWS_SPEC.md §1.10): every When date picker disables days before `minDate` -- today and later
// stay selectable. `minDate: new Date()` (not `startOfDay`) on purpose: the calendar disables by calendar
// day (`isBefore(day, startOfDay(minDate))`), so passing "now" (some time today) must still leave today
// itself clickable.
export const WithMinDate: Story = {
  args: {
    selected: null,
    minDate: new Date()
  },
  play: async ({ args, canvasElement }) => {
    // Wait for today's cell by class, not by its number: the grid also shows the neighbouring months'
    // days, so on e.g. the 30th `getByText('30')` matches two cells.
    await waitFor(() => {
      if (!canvasElement.querySelector('.ember-power-calendar-day--today')) {
        throw new Error("today's cell hasn't rendered yet");
      }
    });

    const disabledDays = canvasElement.querySelectorAll('.ember-power-calendar-day--disabled');
    expect(disabledDays.length).toBeGreaterThan(0);

    const todayCell = canvasElement.querySelector('.ember-power-calendar-day--today');
    expect(todayCell).not.toHaveClass('ember-power-calendar-day--disabled');

    // Clicking a disabled (past) day must not call `onSelect`.
    await userEvent.click(disabledDays[0]);
    expect(args.onSelect).not.toHaveBeenCalled();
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
