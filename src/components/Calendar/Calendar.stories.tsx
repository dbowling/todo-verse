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

// PREFERENCES.md PR7: the first column follows `weekStartsOn` -- the header row rotates with it and the
// first row of the grid starts on that day. A fixed `center` keeps the month deterministic.
const headerLabels = (canvasElement: HTMLElement) =>
  [...canvasElement.querySelectorAll('.ember-power-calendar-weekday')].map(el => el.textContent);

const GRID_ROW = '.ember-power-calendar-row:not(.ember-power-calendar-weekdays)';
const gridCells = (canvasElement: HTMLElement) => [
  ...canvasElement.querySelectorAll(`${GRID_ROW} > div`)
];

export const SundayFirstWeek: Story = {
  args: { selected: null, weekStartsOn: 0, center: new Date(2026, 9, 15) },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(headerLabels(canvasElement)).toHaveLength(7));
    expect(headerLabels(canvasElement)).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
    // October 2026 starts on a Thursday, so a Sunday-first grid opens on Sunday 27 September.
    const [first] = gridCells(canvasElement);
    expect(first).toHaveTextContent('27');
    expect(first).toHaveClass('ember-power-calendar-day--other-month');
    expect(gridCells(canvasElement).length % 7).toBe(0);
  }
};

export const MondayFirstWeek: Story = {
  args: { selected: null, weekStartsOn: 1, center: new Date(2026, 9, 15) },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(headerLabels(canvasElement)).toHaveLength(7));
    expect(headerLabels(canvasElement)).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
    // ...and a Monday-first grid opens on Monday 28 September.
    const [first] = gridCells(canvasElement);
    expect(first).toHaveTextContent('28');
    expect(gridCells(canvasElement).length % 7).toBe(0);
  }
};

// The default, with no `weekStartsOn`, is Monday (PREFERENCES.md PR7).
export const DefaultsToMondayFirst: Story = {
  args: { selected: null, center: new Date(2026, 9, 15) },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(headerLabels(canvasElement)).toHaveLength(7));
    expect(headerLabels(canvasElement)[0]).toBe('Mo');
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
