import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { filterVisibleMenuItems, type FlaggableMenuItem } from './guards';
import { useFlags } from './useFlag';

// F5 (FEATURE_FLAGS.md §4): "menu items ... accept a flag and are omitted when off." Demonstrates
// `filterVisibleMenuItems` (`src/flags/guards.ts`, already unit-tested in `guards.test.ts`) against a
// small fake menu — no real menu in the app defines flagged items yet, so this is the guard mechanism
// itself, for a future menu (e.g. Epic K/E's view switcher) to build on the same way `<Flag>` already lets
// any single element opt in.

interface DemoMenuItem extends FlaggableMenuItem {
  id: string;
  label: string;
}

const MENU_ITEMS: DemoMenuItem[] = [
  { id: 'today', label: 'Today' },
  { id: 'board', label: 'Board', flag: 'view.kanban' },
  { id: 'matrix', label: 'Matrix', flag: 'view.eisenhower' }
];

function MenuItemsDemo() {
  const flags = useFlags();
  const visible = filterVisibleMenuItems(MENU_ITEMS, flags);

  return (
    <ul data-testid="menu">
      {visible.map(item => (
        <li key={item.id}>{item.label}</li>
      ))}
    </ul>
  );
}

const meta: Meta<typeof MenuItemsDemo> = {
  title: 'Flags/MenuItems',
  component: MenuItemsDemo,
  tags: ['autodocs']
};

export default meta;

type Story = StoryObj<typeof MenuItemsDemo>;

export const FlagOn: Story = {
  parameters: { flags: { 'view.kanban': true, 'view.eisenhower': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Today')).toBeInTheDocument();
    expect(canvas.getByText('Board')).toBeInTheDocument();
    expect(canvas.queryByText('Matrix')).not.toBeInTheDocument();
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'view.kanban': false, 'view.eisenhower': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Today')).toBeInTheDocument();
    expect(canvas.queryByText('Board')).not.toBeInTheDocument();
    expect(canvas.queryByText('Matrix')).not.toBeInTheDocument();
  }
};

export const FlagOnMobile: Story = {
  ...FlagOn,
  globals: { viewport: { value: 'iphone16' } }
};

export const FlagOffMobile: Story = {
  ...FlagOff,
  globals: { viewport: { value: 'iphone16' } }
};
