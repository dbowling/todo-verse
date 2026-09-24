import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { Sheet } from './Sheet';

const meta: Meta<typeof Sheet> = {
  title: 'Components/Sheet',
  component: Sheet,
  tags: ['autodocs'],
  args: {
    title: 'When',
    close: fn(),
    children: (
      <div style={{ padding: '0 16px' }}>
        <p>Sheet content goes here.</p>
      </div>
    )
  }
};

export default meta;

type Story = StoryObj<typeof Sheet>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(await body.findByText('When')).toBeInTheDocument();
    expect(await body.findByText('Done')).toBeInTheDocument();
  }
};

export const NoTitle: Story = {
  args: {
    title: undefined
  }
};

// The new components each get a Default and a Compact story (`MOBILE_SPEC.md` §6). `Sheet` itself
// isn't gated by layout — it's always rendered the same way — so this just proves it also renders
// correctly at a compact viewport.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
