import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { tap } from '../../test/touch';
import { Drawer } from './Drawer';

function Demo({ initialOpen = true }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);

  return (
    <div>
      <button onClick={() => setOpen(true)}>Open drawer</button>

      <Drawer open={open} onClose={() => setOpen(false)}>
        <div style={{ padding: 16 }}>
          <p>Sidebar content</p>
        </div>
      </Drawer>
    </div>
  );
}

const meta: Meta<typeof Demo> = {
  title: 'Components/Drawer',
  component: Demo,
  tags: ['autodocs']
};

export default meta;

type Story = StoryObj<typeof Demo>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    expect(await body.findByText('Sidebar content')).toBeInTheDocument();
  }
};

export const ClosedByDefault: Story = {
  args: { initialOpen: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    expect(body.queryByText('Sidebar content')).not.toBeInTheDocument();

    const openButton = await canvas.findByText('Open drawer');
    tap(openButton);

    expect(await body.findByText('Sidebar content')).toBeInTheDocument();
  }
};

// The new components each get a Default and a Compact story (`MOBILE_SPEC.md` §6).
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
