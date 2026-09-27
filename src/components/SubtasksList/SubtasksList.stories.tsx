import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fireEvent, fn, waitFor } from 'storybook/test';
import type { Subtask } from '../../models/types';
import { sampleTaskWithSubtasks } from '../../fixtures/sampleData';
import { SubtasksList } from './SubtasksList';
import { waitForDropTarget } from '../../test/drag';

const sampleItems: Subtask[] = sampleTaskWithSubtasks.subtasks;

const meta: Meta<typeof SubtasksList> = {
  title: 'Components/SubtasksList',
  component: SubtasksList,
  tags: ['autodocs'],
  args: {
    items: sampleItems,
    reorderItems: fn()
  }
};

export default meta;

type Story = StoryObj<typeof SubtasksList>;

export const Default: Story = {};

export const Empty: Story = {
  args: {
    items: []
  }
};

export const AllCompleted: Story = {
  args: {
    items: sampleItems.map(item => ({ ...item, isCompleted: true }))
  }
};

export const Interactive: Story = {
  render: function InteractiveSubtasksList() {
    const [items, setItems] = useState<Subtask[]>(sampleItems);
    return <SubtasksList items={items} reorderItems={setItems} />;
  }
};

// `MOBILE_SPEC.md` §5.4: `SubtasksList` uses `useSortableSensors()` (`MouseSensor` + `TouchSensor`) in
// place of a bare `PointerSensor`. These two stories exercise the sensor wiring end-to-end, reusing the
// `Interactive` story's local-state pattern so a successful drag is visible as a DOM order change.
const dragItems: Subtask[] = sampleItems.slice(0, 2);

function DragReorderDemo() {
  const [items, setItems] = useState<Subtask[]>(dragItems);
  return <SubtasksList items={items} reorderItems={setItems} />;
}

function getNames(canvasElement: HTMLElement) {
  return Array.from(
    canvasElement.querySelectorAll<HTMLInputElement>(
      '.c-subtasks__item:not(.c-subtasks__item--new) .js-input'
    )
  ).map(input => input.value);
}

export const MouseDragReorders: Story = {
  render: () => <DragReorderDemo />,
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(getNames(canvasElement)).toEqual(['Pack the tent', 'Buy groceries'])
    );
    // Let the test harness's own viewport/layout settle (it can still fire a `resize` shortly after
    // mount) before starting the drag — dnd-kit's sensors cancel an in-progress drag on `resize`.
    await new Promise(resolve => setTimeout(resolve, 100));

    const rows = Array.from(
      canvasElement.querySelectorAll<HTMLElement>('.c-subtasks__item:not(.c-subtasks__item--new)')
    );
    const [first, second] = rows;

    // The drag handle (`.js-handle`) carries the sortable listeners, not the whole row.
    const handle = first.querySelector<HTMLElement>('.js-handle')!;
    const firstRect = first.getBoundingClientRect();
    const secondRect = second.getBoundingClientRect();

    fireEvent.mouseDown(handle, { button: 0, clientX: firstRect.x + 5, clientY: firstRect.y + 5 });
    // The `MouseSensor` activation constraint is `distance: 2` — the same feel as before.
    fireEvent.mouseMove(document, { clientX: firstRect.x + 5, clientY: firstRect.y + 10 });
    await waitFor(() => expect(first).toHaveClass('is-dragging'));

    // Move past the second item's center so `closestCenter` picks it as the drop target.
    fireEvent.mouseMove(document, {
      clientX: secondRect.x + 5,
      clientY: secondRect.y + secondRect.height - 2
    });
    await waitForDropTarget(second);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(getNames(canvasElement)).toEqual(['Buy groceries', 'Pack the tent'])
    );
    expect(first).not.toHaveClass('is-dragging');
  }
};

export const TouchLongPressActivatesDrag: Story = {
  render: () => <DragReorderDemo />,
  play: async ({ canvasElement }) => {
    const container = canvasElement.querySelector('.c-subtasks')!;
    const row = canvasElement.querySelector<HTMLElement>(
      '.c-subtasks__item:not(.c-subtasks__item--new)'
    )!;
    const handle = row.querySelector<HTMLElement>('.js-handle')!;
    const rect = handle.getBoundingClientRect();
    const touch = new Touch({
      identifier: 0,
      target: handle,
      clientX: rect.x + 5,
      clientY: rect.y + 5
    });

    fireEvent.touchStart(handle, { touches: [touch], changedTouches: [touch] });

    // The `TouchSensor` activation constraint is a 250ms delay with an 8px tolerance — waiting past it
    // without moving lets the long-press begin a drag rather than being read as a tap/scroll.
    await waitFor(
      () => {
        expect(container).toHaveClass('is-touch-dragging');
        expect(row).toHaveClass('is-dragging');
      },
      { timeout: 1000 }
    );

    fireEvent.touchEnd(handle, { touches: [], changedTouches: [touch] });

    await waitFor(() => expect(container).not.toHaveClass('is-touch-dragging'));
  }
};
