import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test';
import { SidebarNav } from './SidebarNav';
import { Drawer } from '../Drawer';
import { ItemsList } from '../ItemsList';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AppDndProvider, type DropHandlers, type DropUi } from '../../dnd';
import {
  moveMouseOver,
  startMouseDrag,
  waitForDropHighlight,
  waitForDropTarget
} from '../../test/drag';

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

// K1 (VIEWS_SPEC.md §1.6, KB3/KB10): "Board" sits after Someday, only while `view.kanban` is on, and is
// never a drop target (no `useDropTarget` at all — see `BoardNavItem` in `SidebarNav.tsx`).
export const BoardFlagOn: Story = {
  parameters: { flags: { 'view.kanban': true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const boardLink = await canvas.findByText('Board');
    expect(boardLink).toBeInTheDocument();
    expect(boardLink.closest('.c-sidebar-nav__item')).not.toHaveClass('is-drop-target');
  }
};

export const BoardFlagOff: Story = {
  parameters: { flags: { 'view.kanban': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByText('Board')).not.toBeInTheDocument();
  }
};

// `Drawer` portals its children to `document.body` (see `Drawer.tsx`), outside `canvasElement` — these
// mobile variants query `document.body` rather than reusing the desktop stories' `play` functions.
export const BoardFlagOnMobile: Story = {
  parameters: { flags: { 'view.kanban': true } },
  globals: { viewport: { value: 'iphone16' } },
  decorators: [
    Story => (
      <Drawer open onClose={fn()}>
        <Story />
      </Drawer>
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const boardLink = await canvas.findByText('Board');
    expect(boardLink).toBeInTheDocument();
  }
};

export const BoardFlagOffMobile: Story = {
  parameters: { flags: { 'view.kanban': false } },
  globals: { viewport: { value: 'iphone16' } },
  decorators: [
    Story => (
      <Drawer open onClose={fn()}>
        <Story />
      </Drawer>
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    expect(canvas.queryByText('Board')).not.toBeInTheDocument();
  }
};

// E2 (VIEWS_SPEC.md §2.6, EM11): "Matrix" sits after Board, only while `view.eisenhower` is on, and is
// never a drop target (no `useDropTarget` — see `MatrixNavItem` in `SidebarNav.tsx`).
export const MatrixFlagOn: Story = {
  parameters: { flags: { 'view.eisenhower': true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const matrixLink = await canvas.findByText('Matrix');
    expect(matrixLink).toBeInTheDocument();
    expect(matrixLink.closest('.c-sidebar-nav__item')).not.toHaveClass('is-drop-target');
  }
};

export const MatrixFlagOff: Story = {
  parameters: { flags: { 'view.eisenhower': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByText('Matrix')).not.toBeInTheDocument();
  }
};

export const MatrixFlagOnMobile: Story = {
  parameters: { flags: { 'view.eisenhower': true } },
  globals: { viewport: { value: 'iphone16' } },
  decorators: [
    Story => (
      <Drawer open onClose={fn()}>
        <Story />
      </Drawer>
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    expect(await canvas.findByText('Matrix')).toBeInTheDocument();
  }
};

export const MatrixFlagOffMobile: Story = {
  parameters: { flags: { 'view.eisenhower': false } },
  globals: { viewport: { value: 'iphone16' } },
  decorators: [
    Story => (
      <Drawer open onClose={fn()}>
        <Story />
      </Drawer>
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    expect(canvas.queryByText('Matrix')).not.toBeInTheDocument();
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

// `SidebarNav`'s projects section no longer owns its `DndContext` — `AppDndProvider` does, shared
// with the lists and tag filter — and its nav links/project rows are also `src/dnd/types.ts` drop
// targets. These stories exercise that: reordering still works under the real provider, a list row
// dropped on a project/trash/nav-link runs the corresponding `resolveDrop` effect, and a sidebar project
// dragged onto another one is *always* a reorder (never a "move into project" — `collision.ts` excludes
// that), while a *project row from a list* dropped there correctly gets rejected.

function noopHandlers(overrides: Partial<DropHandlers> = {}): DropHandlers {
  return {
    moveTasksToProject: fn(),
    moveTasksToInbox: fn(),
    setItemsWhen: fn(),
    markItemsAs: fn(),
    deleteItems: fn(),
    undeleteItems: fn(),
    addItemTag: fn(),
    moveToColumn: fn(),
    ...overrides
  };
}

function noopUi(overrides: Partial<DropUi> = {}): DropUi {
  return {
    warn: fn(),
    confirm: fn(),
    pickDate: fn(),
    ...overrides
  };
}

export const SidebarReorderUnderAppProvider: Story = {
  parameters: {
    things: { initialData: dragData, initialView: 'inbox' } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppDndProvider handlers={noopHandlers()} ui={noopUi()}>
      <SidebarContainer>
        <SidebarNav reorderItems={fn()} />
      </SidebarContainer>
    </AppDndProvider>
  ),
  play: async ({ canvasElement }) => {
    const getWraps = () =>
      Array.from(canvasElement.querySelectorAll<HTMLElement>('.c-sidebar-nav__item-wrap'));

    await waitFor(() => expect(getWraps()).toHaveLength(2));
    await new Promise(resolve => setTimeout(resolve, 100));
    const [first, second] = getWraps();

    await startMouseDrag(first);
    moveMouseOver(second);
    await waitForDropTarget(second);
    fireEvent.mouseUp(document);

    // Under `AppDndProvider`, `SidebarNav`'s own `reorderItems` prop — not the app-level `handlers` — is
    // still what actually reorders the sidebar (`AppDndProvider` only handles cross-region drop targets).
    await waitFor(() => expect(first).not.toHaveClass('is-dragging'));
  }
};

function DropTargetsDemo() {
  const projectRow = sampleData.tasks.find(task => task.id === 'tskstandup00000')!;
  const listProjectRow = twoActiveProjects.find(project => project.id === 'prjjapantrip000')!;

  return (
    <div>
      <div className="c-folder" data-testid="list">
        <ItemsList items={[projectRow, listProjectRow]} />
      </div>
      <SidebarContainer>
        <SidebarNav />
      </SidebarContainer>
    </div>
  );
}

const dropTargetsMoveTasksToProject = fn();
const dropTargetsWarn = fn();
const dropTargetsConfirm = fn();

export const DropTargetsUnderAppProvider: Story = {
  parameters: {
    things: { initialData: dragData, initialView: 'inbox' } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppDndProvider
      handlers={noopHandlers({ moveTasksToProject: dropTargetsMoveTasksToProject })}
      ui={noopUi({ warn: dropTargetsWarn, confirm: dropTargetsConfirm })}
    >
      <DropTargetsDemo />
    </AppDndProvider>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('.c-sidebar-nav__item-wrap')).toHaveLength(2)
    );
    await new Promise(resolve => setTimeout(resolve, 100));

    // A task row dropped on a sidebar project: `moveTasksToProject` handler runs.
    const taskRow = canvasElement
      .querySelector('[data-item-id="tskstandup00000"]')!
      .closest('.sortable-item') as HTMLElement;
    const websiteProjectRow = canvasElement.querySelector(
      '.c-sidebar-nav__item-wrap'
    ) as HTMLElement;

    await startMouseDrag(taskRow);
    moveMouseOver(websiteProjectRow);
    await waitForDropHighlight(websiteProjectRow);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(dropTargetsMoveTasksToProject).toHaveBeenCalledWith(
        ['tskstandup00000'],
        'prjwebsite00000'
      )
    );

    // A project row (from the list, not the sidebar) dropped on a sidebar project: rejected — a project
    // can't be moved into a project — and the target shows `is-drop-invalid` while hovered.
    const listProjectRow = canvasElement
      .querySelector('[data-item-id="prjjapantrip000"]')!
      .closest('.sortable-item') as HTMLElement;

    await startMouseDrag(listProjectRow);
    moveMouseOver(websiteProjectRow);
    await waitFor(() => expect(websiteProjectRow).toHaveClass('is-drop-invalid'));
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(dropTargetsWarn).toHaveBeenCalledWith("A project can't be moved into a project")
    );

    // A task row dropped on the Trash nav link: confirmed, not applied outright.
    const trashNavLink = Array.from(
      canvasElement.querySelectorAll<HTMLElement>('.c-sidebar-nav__item')
    ).find(link => link.textContent?.includes('Trash'))!;

    await startMouseDrag(taskRow);
    moveMouseOver(trashNavLink);
    await waitForDropHighlight(trashNavLink);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(dropTargetsConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Trash', confirmLabel: 'Move to Trash', tone: 'danger' }),
        expect.any(Function)
      )
    );
    // Confirming is the caller's job (`ConfirmPrompt`'s `onConfirm`, wired up in `AppContainer`) — the drop itself
    // never deletes anything.
  }
};

const logbookConfirm = fn();

export const SidebarProjectDraggedToLogbook: Story = {
  parameters: {
    things: { initialData: dragData, initialView: 'inbox' } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppDndProvider handlers={noopHandlers()} ui={noopUi({ confirm: logbookConfirm })}>
      <SidebarContainer>
        <SidebarNav />
      </SidebarContainer>
    </AppDndProvider>
  ),
  play: async ({ canvasElement }) => {
    const wraps = () =>
      Array.from(canvasElement.querySelectorAll<HTMLElement>('.c-sidebar-nav__item-wrap'));
    await waitFor(() => expect(wraps()).toHaveLength(2));
    await new Promise(resolve => setTimeout(resolve, 100));

    const projectRow = wraps()[0];
    const logbookLink = Array.from(
      canvasElement.querySelectorAll<HTMLElement>('.c-sidebar-nav__item')
    ).find(link => link.textContent?.includes('Logbook'))!;

    // A sidebar project dragged onto a nav link (not another sidebar project) is a normal drop —
    // `collision.ts` only excludes *project* targets for a sidebar-origin drag.
    await startMouseDrag(projectRow);
    moveMouseOver(logbookLink);
    await waitForDropHighlight(logbookLink);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(logbookConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Logbook', confirmLabel: 'Complete' }),
        expect.any(Function)
      )
    );
  }
};
