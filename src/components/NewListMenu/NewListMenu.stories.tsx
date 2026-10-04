import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import { NewListMenu } from './NewListMenu';

// AF4 (AREAS_AND_OKRS.md §3.5): the sidebar's "New" menu, shown while `area.focus` is on. No Ember original.

const meta: Meta<typeof NewListMenu> = {
  title: 'Components/NewListMenu',
  component: NewListMenu,
  tags: ['autodocs'],
  args: { onNewProject: fn(), onNewArea: fn() },
  decorators: [
    Story => (
      <div className="l-container__sidebar" style={{ paddingTop: 120 }}>
        <div className="c-sidebar-actions">
          <Story />
        </div>
      </div>
    )
  ]
};

export default meta;

type Story = StoryObj<typeof NewListMenu>;

export const Default: Story = {};

export const Open: Story = {
  play: async ({ canvasElement }) => {
    within(canvasElement).getByTestId('new-list-menu').click();
    const menu = await within(canvasElement.ownerDocument.body).findByRole('menu', { name: 'New' });
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(2);
  }
};

export const OpenCompact: Story = {
  ...Open,
  globals: { viewport: { value: 'iphone16' } }
};

export const ChoosingAnItemRunsItAndCloses: Story = {
  play: async ({ canvasElement, args }) => {
    const body = within(canvasElement.ownerDocument.body);
    within(canvasElement).getByTestId('new-list-menu').click();
    (await body.findByRole('menuitem', { name: 'New Area' })).click();

    expect(args.onNewArea).toHaveBeenCalledTimes(1);
    expect(args.onNewProject).not.toHaveBeenCalled();
    await waitFor(() => expect(body.queryByRole('menu')).not.toBeInTheDocument());
  }
};
