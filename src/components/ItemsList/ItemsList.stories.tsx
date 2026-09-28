import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, waitFor } from 'storybook/test';
import type { Item } from '../../models/types';
import { projects, sampleData, tasks } from '../../fixtures/sampleData';
import { sortByOrder } from '../../models/order';
import { isProcessed } from '../../models/selectors';
import { useThings } from '../../state';
import { AppDndProvider, useDropTarget, type DropHandlers, type DropUi } from '../../dnd';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ItemsList } from './ItemsList';
import {
  moveMouseOver,
  startMouseDrag,
  waitForDropHighlight,
  waitForDropTarget
} from '../../test/drag';

const mixedItems: Item[] = sortByOrder([
  projects.find(project => project.id === 'prjwebsite00000')!,
  tasks.find(task => task.id === 'tskstandup00000')!,
  tasks.find(task => task.id === 'tsktaxdocs00000')!,
  tasks.find(task => task.id === 'tskweekendcamp0')!
]);

const logbookItems: Item[] = [
  tasks.find(task => task.id === 'tskcompleted000')!,
  tasks.find(task => task.id === 'tskcanceled0000')!
];

const meta: Meta<typeof ItemsList> = {
  title: 'Components/ItemsList',
  component: ItemsList,
  tags: ['autodocs'],
  args: {
    items: mixedItems,
    selectBetween: fn()
  },
  decorators: [
    Story => (
      <div className="c-folder">
        <Story />
      </div>
    )
  ],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ItemsList>;

export const Default: Story = {};

export const Empty: Story = {
  args: { items: [] }
};

export const ReadOnlyLogbook: Story = {
  args: { items: logbookItems, isSortable: false }
};

// UX_IMPROVEMENTS.md M1: completing a task removes it from an active-items list (`isProcessed`
// filters it out, mirroring the real views), and `ItemsList`/`SortableItem`'s `AnimatePresence` +
// `collapse` animate the row out rather than making it vanish on the same frame. Animations are
// skipped in this Vitest project (`src/test/motion-setup.ts`), but the exit still unmounts a frame
// later, hence `waitFor`. Runs before the drag stories below: dnd-kit's `MouseSensor` adds a
// capturing, document-level `click` blocker for ~50ms after a drag ends (`core.cjs.development.js`'s
// `AbstractPointerSensor.handleStart`/`detach`), which would otherwise swallow this checkbox click.
// M9's completion linger (`completionLingerMs`, `ItemsTask.toggleCheckbox`) delays the actual
// `markItemsAs` write, so the removal `waitFor` below needs more than the 1000ms default timeout.
function CompletableItemsDemo() {
  const { data } = useThings();
  const items = sortByOrder(
    data.tasks.filter(
      task => (task.id === 'tskstandup00000' || task.id === 'tsktaxdocs00000') && !isProcessed(task)
    )
  );

  return (
    <div className="c-folder">
      <ItemsList items={items} />
    </div>
  );
}

export const CompletingRowAnimatesOut: Story = {
  render: () => <CompletableItemsDemo />,
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-item-id="tskstandup00000"]')).toBeInTheDocument()
    );

    const row = canvasElement.querySelector('[data-item-id="tskstandup00000"]') as HTMLElement;
    const checkbox = row.querySelector('.js-checkbox') as HTMLElement;
    fireEvent.click(checkbox);

    await waitFor(
      () =>
        expect(
          canvasElement.querySelector('[data-item-id="tskstandup00000"]')
        ).not.toBeInTheDocument(),
      { timeout: 2000 }
    );
    // The other row is unaffected.
    expect(canvasElement.querySelector('[data-item-id="tsktaxdocs00000"]')).toBeInTheDocument();
  }
};

// UX_IMPROVEMENTS.md M9: completing a to-do (not un-completing) lingers for `completionLingerMs`
// before `markItemsAs` actually fires and the M1 exit removes the row — the checkbox looks checked
// immediately, but the write (and so the exit) is delayed.
export const CompletionLingersThenAnimatesOut: Story = {
  render: () => <CompletableItemsDemo />,
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-item-id="tskstandup00000"]')).toBeInTheDocument()
    );

    const row = canvasElement.querySelector('[data-item-id="tskstandup00000"]') as HTMLElement;
    const checkbox = row.querySelector('.js-checkbox') as HTMLElement;
    fireEvent.click(checkbox);

    // Checked and still present right after the click — the write hasn't landed yet.
    await waitFor(() => expect(checkbox).toHaveClass('is-checked'));
    expect(canvasElement.querySelector('[data-item-id="tskstandup00000"]')).toBeInTheDocument();

    await waitFor(
      () =>
        expect(
          canvasElement.querySelector('[data-item-id="tskstandup00000"]')
        ).not.toBeInTheDocument(),
      { timeout: 2000 }
    );
    // The other row is unaffected.
    expect(canvasElement.querySelector('[data-item-id="tsktaxdocs00000"]')).toBeInTheDocument();
  }
};

// A second checkbox click during the linger cancels the pending completion: unchecked, nothing
// written, row stays put past the linger window.
export const SecondClickCancelsCompletionLinger: Story = {
  render: () => <CompletableItemsDemo />,
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-item-id="tskstandup00000"]')).toBeInTheDocument()
    );

    const row = canvasElement.querySelector('[data-item-id="tskstandup00000"]') as HTMLElement;
    const checkbox = row.querySelector('.js-checkbox') as HTMLElement;
    fireEvent.click(checkbox);
    await waitFor(() => expect(checkbox).toHaveClass('is-checked'));

    fireEvent.click(checkbox);
    await waitFor(() => expect(checkbox).not.toHaveClass('is-checked'));

    await new Promise(resolve => setTimeout(resolve, 700));
    expect(canvasElement.querySelector('[data-item-id="tskstandup00000"]')).toBeInTheDocument();
  }
};

// `MOBILE_SPEC.md` §5.4: `ItemsList` uses `useSortableSensors()` (`MouseSensor` + `TouchSensor`) in place
// of a bare `PointerSensor`. These two stories exercise the sensor wiring end-to-end against a real
// `ThingsProvider` (the global decorator, `.storybook/preview.tsx`) — items are re-derived from context
// on every render, so a successful drag is visible as a DOM order change, not just a callback spy.
function DragReorderDemo() {
  const { data } = useThings();
  const items = sortByOrder(
    data.tasks.filter(task => task.id === 'tskstandup00000' || task.id === 'tsktaxdocs00000')
  );

  return (
    <div className="c-folder">
      <ItemsList items={items} />
    </div>
  );
}

function getOrder(canvasElement: HTMLElement) {
  return Array.from(canvasElement.querySelectorAll('[data-item-id]')).map(el =>
    el.getAttribute('data-item-id')
  );
}

export const MouseDragReorders: Story = {
  render: () => <DragReorderDemo />,
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(getOrder(canvasElement)).toEqual(['tskstandup00000', 'tsktaxdocs00000'])
    );
    // Let the test harness's own viewport/layout settle (it can still fire a `resize` shortly after
    // mount) before starting the drag — dnd-kit's sensors cancel an in-progress drag on `resize`.
    await new Promise(resolve => setTimeout(resolve, 100));

    const first = canvasElement
      .querySelector('[data-item-id="tskstandup00000"]')!
      .closest('.sortable-item')!;
    const second = canvasElement
      .querySelector('[data-item-id="tsktaxdocs00000"]')!
      .closest('.sortable-item')!;

    const firstRect = first.getBoundingClientRect();
    const secondRect = second.getBoundingClientRect();

    fireEvent.mouseDown(first, { button: 0, clientX: firstRect.x + 10, clientY: firstRect.y + 5 });
    // The `MouseSensor` activation constraint is `distance: 2` — the same feel as before — so the drag
    // only starts once the pointer has moved past that threshold.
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
      expect(getOrder(canvasElement)).toEqual(['tsktaxdocs00000', 'tskstandup00000'])
    );
    expect(first).not.toHaveClass('is-dragging');
  }
};

export const TouchLongPressActivatesDrag: Story = {
  render: () => <DragReorderDemo />,
  play: async ({ canvasElement }) => {
    const item = canvasElement
      .querySelector('[data-item-id="tskstandup00000"]')!
      .closest('.sortable-item')!;
    const container = canvasElement.querySelector('.c-items-list')!;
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

// `ItemsList` no longer owns its `DndContext` — `AppDndProvider` does, shared with the sidebar and
// tag filter. These stories exercise that: reordering still works when wrapped in the real provider
// (rather than `DndScope`'s stand-alone fallback), two lists sharing one `DndContext` don't cross-reorder
// into each other, and a row in a non-sortable list (`isSortable={false}`) can still be dragged onto an
// app-level drop target even though it can't be reordered.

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

export const ReordersUnderAppDndProvider: Story = {
  render: () => (
    <AppDndProvider handlers={noopHandlers()} ui={noopUi()}>
      <DragReorderDemo />
    </AppDndProvider>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(getOrder(canvasElement)).toEqual(['tskstandup00000', 'tsktaxdocs00000'])
    );
    await new Promise(resolve => setTimeout(resolve, 100));

    const first = canvasElement
      .querySelector('[data-item-id="tskstandup00000"]')!
      .closest('.sortable-item') as HTMLElement;
    const second = canvasElement
      .querySelector('[data-item-id="tsktaxdocs00000"]')!
      .closest('.sortable-item') as HTMLElement;

    await startMouseDrag(first);
    moveMouseOver(second);
    await waitForDropTarget(second);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(getOrder(canvasElement)).toEqual(['tsktaxdocs00000', 'tskstandup00000'])
    );
    expect(first).not.toHaveClass('is-dragging');
  }
};

function TwoListsDemo() {
  const { data } = useThings();
  const listA = sortByOrder(
    data.tasks.filter(task => task.id === 'tskstandup00000' || task.id === 'tsktaxdocs00000')
  );
  const listB = sortByOrder(
    data.tasks.filter(task => task.id === 'tskdentist00000' || task.id === 'tskrenewpass000')
  );

  return (
    <div>
      <div className="c-folder" data-testid="list-a">
        <ItemsList items={listA} />
      </div>
      <div className="c-folder" data-testid="list-b">
        <ItemsList items={listB} />
      </div>
    </div>
  );
}

export const TwoListsDontCrossReorder: Story = {
  render: () => (
    <AppDndProvider handlers={noopHandlers()} ui={noopUi()}>
      <TwoListsDemo />
    </AppDndProvider>
  ),
  play: async ({ canvasElement }) => {
    const listB = canvasElement.querySelector('[data-testid="list-b"]') as HTMLElement;

    await waitFor(() => expect(getOrder(listB)).toEqual(['tskdentist00000', 'tskrenewpass000']));
    await new Promise(resolve => setTimeout(resolve, 100));

    const dragged = canvasElement
      .querySelector('[data-item-id="tskstandup00000"]')!
      .closest('.sortable-item') as HTMLElement;
    const otherListRow = canvasElement
      .querySelector('[data-item-id="tskrenewpass000"]')!
      .closest('.sortable-item') as HTMLElement;

    await startMouseDrag(dragged);
    moveMouseOver(otherListRow);
    // No `closestCenter` candidate exists across containers (`appCollisionDetection`), so there's
    // nothing to wait for here becoming a drop target — just give it a beat to (not) happen.
    await new Promise(resolve => setTimeout(resolve, 100));
    fireEvent.mouseUp(document);

    await waitFor(() => expect(dragged).not.toHaveClass('is-dragging'));
    // List B — the list the drag never belonged to — is completely untouched.
    expect(getOrder(listB)).toEqual(['tskdentist00000', 'tskrenewpass000']);
  }
};

function NonSortableListWithTarget() {
  const { data } = useThings();
  const items = sortByOrder(data.tasks.filter(task => task.id === 'tskcompleted000'));
  const { setNodeRef, dropClassName } = useDropTarget('story-project-target', {
    type: 'project',
    projectId: 'prjwebsite00000'
  });

  return (
    <div>
      <div className="c-folder" data-testid="non-sortable-list">
        <ItemsList items={items} isSortable={false} />
      </div>
      <div ref={setNodeRef} data-testid="target" className={dropClassName}>
        Website project
      </div>
    </div>
  );
}

const nonSortableListMoveTasksToProject = fn();

export const DragsFromNonSortableList: Story = {
  render: () => (
    <AppDndProvider
      handlers={noopHandlers({ moveTasksToProject: nonSortableListMoveTasksToProject })}
      ui={noopUi()}
    >
      <NonSortableListWithTarget />
    </AppDndProvider>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-item-id="tskcompleted000"]')).toBeInTheDocument()
    );
    await new Promise(resolve => setTimeout(resolve, 100));

    const row = canvasElement
      .querySelector('[data-item-id="tskcompleted000"]')!
      .closest('.sortable-item') as HTMLElement;
    const target = canvasElement.querySelector('[data-testid="target"]') as HTMLElement;

    // Draggable even though the list isn't sortable.
    await startMouseDrag(row);

    moveMouseOver(target);
    await waitForDropHighlight(target);
    fireEvent.mouseUp(document);

    // `tskcompleted000` is completed, not deleted, not already in `prjwebsite00000` — a real drop here
    // resolves to `apply moveToProject`.
    await waitFor(() =>
      expect(nonSortableListMoveTasksToProject).toHaveBeenCalledWith(
        ['tskcompleted000'],
        'prjwebsite00000'
      )
    );
  }
};
