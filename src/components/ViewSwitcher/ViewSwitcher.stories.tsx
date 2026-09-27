import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ViewSwitcher, type ViewSwitcherProps } from './ViewSwitcher';

// VIEWS_SPEC.md §1.6 (K1): the presentational List/Board segmented control -- no store, no flag check
// (that's `ViewSwitcherSlot`, `Flags/ViewSwitcherSlot`).

function ControlledViewSwitcher(props: Partial<ViewSwitcherProps>) {
  const [value, setValue] = useState<ViewSwitcherProps['value']>(props.value ?? 'list');
  return (
    <ViewSwitcher
      value={value}
      onChange={mode => {
        props.onChange?.(mode);
        setValue(mode);
      }}
    />
  );
}

const meta: Meta<typeof ViewSwitcher> = {
  title: 'Components/ViewSwitcher',
  component: ViewSwitcher,
  tags: ['autodocs'],
  args: { value: 'list', onChange: fn() }
};

export default meta;

type Story = StoryObj<typeof ViewSwitcher>;

export const Default: Story = {};

export const BoardSelected: Story = {
  args: { value: 'board' }
};

export const Mobile: Story = {
  globals: { viewport: { value: 'iphone16' } }
};

// Clicking the other option selects it, and arrow keys move the selection -- both must update
// `aria-checked`, the source of truth for which option a screen reader (and this test) sees as chosen.
export const Interactive: Story = {
  render: () => <ControlledViewSwitcher />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const listOption = canvas.getByRole('radio', { name: 'List' });
    const boardOption = canvas.getByRole('radio', { name: 'Board' });
    expect(listOption).toHaveAttribute('aria-checked', 'true');
    expect(boardOption).toHaveAttribute('aria-checked', 'false');

    await userEvent.click(boardOption);
    await expect(boardOption).toHaveAttribute('aria-checked', 'true');
    await expect(listOption).toHaveAttribute('aria-checked', 'false');

    await userEvent.keyboard('{ArrowLeft}');
    await expect(listOption).toHaveAttribute('aria-checked', 'true');
    await expect(document.activeElement).toBe(listOption);

    await userEvent.keyboard('{ArrowRight}');
    await expect(boardOption).toHaveAttribute('aria-checked', 'true');
  }
};
