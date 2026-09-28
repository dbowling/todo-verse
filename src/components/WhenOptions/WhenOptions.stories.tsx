import type { Meta, StoryObj } from '@storybook/react-vite';
import { addDays } from 'date-fns';
import { expect, fn, userEvent, waitFor } from 'storybook/test';
import { WhenOptions } from './WhenOptions';

const meta: Meta<typeof WhenOptions> = {
  title: 'Components/WhenOptions',
  component: WhenOptions,
  tags: ['autodocs'],
  args: {
    selectedDate: null,
    setWhen: fn()
  }
};

export default meta;

type Story = StoryObj<typeof WhenOptions>;

export const Default: Story = {};

export const WithUpcomingDateSelected: Story = {
  args: {
    selectedDate: addDays(new Date(), 5)
  }
};

// MOBILE_SPEC.md §5.7/§7 (batch d): full-width rows and a wider calendar when rendered inside a `Sheet`.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};

// KB20 (VIEWS_SPEC.md §1.10): the calendar's past days are disabled here too, and picking one doesn't
// call `setWhen` -- the shared `Calendar` `minDate` prop, not a special case in this component.
export const PastDatesDisabled: Story = {
  play: async ({ args, canvasElement }) => {
    await waitFor(() =>
      expect(
        canvasElement.querySelector('[data-test-when-options-item="today"]')
      ).toBeInTheDocument()
    );

    const disabledDays = canvasElement.querySelectorAll('.ember-power-calendar-day--disabled');
    expect(disabledDays.length).toBeGreaterThan(0);

    await userEvent.click(disabledDays[0]);
    expect(args.setWhen).not.toHaveBeenCalled();
  }
};
