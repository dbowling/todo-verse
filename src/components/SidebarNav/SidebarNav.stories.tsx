import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, waitFor } from 'storybook/test';
import { SidebarNav } from './SidebarNav';
import { Drawer } from '../Drawer';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { waitForDropTarget } from '../../test/drag';

function SidebarContainer({ children }: { children: React.ReactNode }) {
  return <div className="l-container__sidebar">{children}</div>;
}

const meta: Meta<typeof SidebarNav> = {
  title: 'Components/SidebarNav',
  component: SidebarNav,
  tags: ['autodocs'],
  args: {
    reorderItems: fn()
  },
  decorators: [
    Story => (
      <SidebarContainer>
        <Story />
      </SidebarContainer>
    )
  ],
  parameters: {
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof SidebarNav>;

export const Default: Story = {};

export const TodaySelected: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  }
};

export const ProjectSelected: Story = {
  parameters: {
    things: {
      initialData: sampleData,
      initialView: { project: sampleData.projects[0].id }
    } satisfies ThingsStoryParameters
  }
};

export const NoProjects: Story = {
  parameters: {
    things: {
      initialData: { ...sampleData, projects: [] },
      initialView: 'inbox'
    } satisfies ThingsStoryParameters
  }
};

// The new components each get a Default and a Compact story (`MOBILE_SPEC.md` §6); `SidebarNav` is
// listed by name as one that also needs it rendered inside `Drawer`, its compact home (`AppContainer`).
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  decorators: [
    Story => (
      <Drawer open onClose={fn()}>
        <Story />
      </Drawer>
    )
  ]
};

// `MOBILE_SPEC.md` §5.4: `SidebarNav`'s project list uses `useSortableSensors()` (`MouseSensor` +
// `TouchSensor`) in place of a bare `PointerSensor`. Two active projects (the default fixture only has
// one) so a drag has somewhere to go; `reorderItems` is the `fn()` mock from `meta.args`, so a
// successful drag is asserted directly against the callback.
const twoActiveProjects = sampleData.projects.map(project =>
  project.id === 'prjnewsletter00'
    ? project
    : { ...project, status: 'new' as const, when: 'anytime' as const }
);
const dragData = { ...sampleData, projects: twoActiveProjects };

export const MouseDragReorders: Story = {
  parameters: {
    things: { initialData: dragData, initialView: 'inbox' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement, args }) => {
    const getWraps = () =>
      Array.from(canvasElement.querySelectorAll<HTMLElement>('.c-sidebar-nav__item-wrap'));

    await waitFor(() => expect(getWraps()).toHaveLength(2));
    // Let the test harness's own viewport/layout settle (it can still fire a `resize` shortly after
    // mount) before starting the drag — dnd-kit's sensors cancel an in-progress drag on `resize`.
    await new Promise(resolve => setTimeout(resolve, 100));
    const [first, second] = getWraps();

    const firstRect = first.getBoundingClientRect();
    const secondRect = second.getBoundingClientRect();

    fireEvent.mouseDown(first, { button: 0, clientX: firstRect.x + 10, clientY: firstRect.y + 5 });
    // The `MouseSensor` activation constraint is `distance: 2` — the same feel as before.
    fireEvent.mouseMove(document, { clientX: firstRect.x + 10, clientY: firstRect.y + 10 });
    await waitFor(() => expect(first).toHaveClass('is-dragging'));

    // Move past the second item's center so `closestCenter` picks it as the drop target.
    fireEvent.mouseMove(document, {
      clientX: secondRect.x + 10,
      clientY: secondRect.y + secondRect.height - 2
    });
    await waitForDropTarget(second);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(args.reorderItems).toHaveBeenCalledWith(['prjjapantrip000', 'prjwebsite00000'])
    );
    expect(first).not.toHaveClass('is-dragging');
  }
};

export const TouchLongPressActivatesDrag: Story = {
  parameters: {
    things: { initialData: dragData, initialView: 'inbox' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    const container = canvasElement.querySelector('.c-sidebar-nav')!;
    const item = canvasElement.querySelector<HTMLElement>('.c-sidebar-nav__item-wrap')!;
    const rect = item.getBoundingClientRect();
    const touch = new Touch({
      identifier: 0,
      target: item,
      clientX: rect.x + 10,
      clientY: rect.y + 5
    });

    fireEvent.touchStart(item, { touches: [touch], changedTouches: [touch] });

    // The `TouchSensor` activation constraint is a 250ms delay with an 8px tolerance — waiting past it
    // without moving lets the long-press begin a drag rather than being read as a tap/scroll.
    await waitFor(
      () => {
        expect(container).toHaveClass('is-touch-dragging');
        expect(item).toHaveClass('is-dragging');
      },
      { timeout: 1000 }
    );

    fireEvent.touchEnd(item, { touches: [], changedTouches: [touch] });

    await waitFor(() => expect(container).not.toHaveClass('is-touch-dragging'));
  }
};
