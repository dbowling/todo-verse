import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { expect, within } from 'storybook/test';
import { sampleData, withAreas } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ShortcutsDialog } from './ShortcutsDialog';

const meta: Meta<typeof ShortcutsDialog> = {
  title: 'Components/ShortcutsDialog',
  component: ShortcutsDialog,
  tags: ['autodocs'],
  args: {
    close: fn()
  }
};

export default meta;

type Story = StoryObj<typeof ShortcutsDialog>;

export const Default: Story = {};

// AF3 (AO28): ⌥0–⌥9 are listed only while `area.focus` is on and at least one area exists.
export const FocusShortcuts: Story = {
  parameters: {
    things: { initialData: withAreas(sampleData) } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Focus on All')).toBeInTheDocument();
    expect(canvas.getByText('Focus on an area (1st to 9th)')).toBeInTheDocument();
  }
};

export const FocusShortcutsNoAreas: Story = {
  parameters: { flags: { 'area.focus': true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Global')).toBeInTheDocument();
    expect(canvas.queryByText('Focus on All')).not.toBeInTheDocument();
  }
};

export const FocusShortcutsFlagOff: Story = {
  parameters: {
    things: { initialData: withAreas(sampleData) } satisfies ThingsStoryParameters,
    flags: { 'area.focus': false }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Global')).toBeInTheDocument();
    expect(canvas.queryByText('Focus on All')).not.toBeInTheDocument();
  }
};
