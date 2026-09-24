import type { Meta, StoryObj } from '@storybook/react-vite';
import { ListPlaceholder } from './ListPlaceholder';

const meta: Meta<typeof ListPlaceholder> = {
  title: 'Components/ListPlaceholder',
  component: ListPlaceholder,
  tags: ['autodocs'],
  args: {
    folder: 'anytime'
  }
};

export default meta;

type Story = StoryObj<typeof ListPlaceholder>;

export const Default: Story = {};

export const Inbox: Story = {
  args: { folder: 'inbox' }
};

export const Today: Story = {
  args: { folder: 'today' }
};

export const Someday: Story = {
  args: { folder: 'someday' }
};

export const Upcoming: Story = {
  args: { folder: 'upcoming' }
};

export const Logbook: Story = {
  args: { folder: 'logbook' }
};

export const Trash: Story = {
  args: { folder: 'trash' }
};

export const Project: Story = {
  args: { folder: 'project' }
};
