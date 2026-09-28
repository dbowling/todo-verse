import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { DragPreview } from './DragPreview';

const meta: Meta<typeof DragPreview> = {
  title: 'Components/DragPreview',
  component: DragPreview,
  tags: ['autodocs'],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof DragPreview>;

export const Default: Story = {
  args: { ids: ['tskstandup00000'] }
};

export const Project: Story = {
  args: { ids: ['prjwebsite00000'] }
};

export const MultipleItems: Story = {
  args: { ids: ['tskstandup00000', 'tsktaxdocs00000', 'prjwebsite00000'] }
};

export const Empty: Story = {
  args: { ids: [] }
};
