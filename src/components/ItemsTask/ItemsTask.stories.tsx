import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement, ReactNode } from 'react';
import { useEffect } from 'react';
import { expect, fireEvent, fn, waitFor } from 'storybook/test';
import type { Task } from '../../models/types';
import {
  sampleCanceledTask,
  sampleCompletedTask,
  sampleData,
  sampleOverdueTask,
  sampleTask
} from '../../fixtures/sampleData';
import { useItemSelector, useTaskEditor } from '../../state';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { SyncContext } from '../../sync/status';
import { createFakeSyncEngine } from '../../sync/test/fakeEngine';
import { makeQuarantineEntry, makeWireChange } from '../../sync/test/syncFixtures';
import { tap } from '../../test/touch';
import { ItemsTask } from './ItemsTask';

// `ItemsTask` no longer calls `useSortable` itself — that now lives on `ItemsList`'s `SortableItem`
// wrapper — so no `DndContext`/`SortableContext` ancestor is needed here. Still wrapped in a `.c-folder`
// container so it renders with the padding of a real folder/list page.
function FolderContainer({ children }: { items: Task[]; children: ReactNode }) {
  return <div className="c-folder">{children}</div>;
}

function withSelected(taskId: string) {
  return function Decorator(Story: () => ReactElement) {
    function SelectOnMount({ children }: { children: ReactNode }) {
      const itemSelector = useItemSelector();
      useEffect(() => {
        itemSelector.selectOnly(taskId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return <>{children}</>;
    }

    return (
      <SelectOnMount>
        <Story />
      </SelectOnMount>
    );
  };
}

function withSyncIssue(taskId: string) {
  return function Decorator(Story: () => ReactElement) {
    const engine = createFakeSyncEngine({
      quarantine: [
        makeQuarantineEntry({
          unit: {
            seq: 1,
            createdAt: new Date(Date.now() - 3 * 60 * 1000).toISOString(),
            actionType: 'UPDATE_TASK',
            changes: [makeWireChange('tasks', taskId, { name: 'Renamed while offline' })],
            attempts: 2
          }
        })
      ]
    });

    return (
      <SyncContext.Provider value={engine}>
        <Story />
      </SyncContext.Provider>
    );
  };
}

function withEditing(task: Task) {
  return function Decorator(Story: () => ReactElement) {
    function EditOnMount({ children }: { children: ReactNode }) {
      const taskEditor = useTaskEditor();
      useEffect(() => {
        taskEditor.edit(task);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [task.id]);

      if (!taskEditor.isEditing(task.id)) {
        return null;
      }

      return <>{children}</>;
    }

    return (
      <EditOnMount>
        <Story />
      </EditOnMount>
    );
  };
}

const meta: Meta<typeof ItemsTask> = {
  title: 'Components/ItemsTask',
  component: ItemsTask,
  tags: ['autodocs'],
  args: {
    task: sampleTask,
    selectBetween: fn()
  },
  decorators: [
    (Story, context) => (
      <FolderContainer items={[context.args.task as Task]}>
        <Story />
      </FolderContainer>
    )
  ],
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ItemsTask>;

export const Default: Story = {};

export const Completed: Story = {
  args: { task: sampleCompletedTask }
};

export const Canceled: Story = {
  args: { task: sampleCanceledTask }
};

export const Selected: Story = {
  decorators: [withSelected(sampleTask.id)]
};

export const Editing: Story = {
  decorators: [withEditing(sampleTask)]
};

export const WithDeadlineTagsAndNotes: Story = {
  args: { task: sampleOverdueTask }
};

// MOBILE_SPEC.md §6 touch interaction test #1: touch-tapping a task opens the `TaskForm`.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const item = canvasElement.querySelector('.js-item') as HTMLElement;
    expect(item).toBeInTheDocument();

    tap(item);

    await waitFor(() => {
      expect(canvasElement.querySelector('[data-test-task-name-input]')).toBeInTheDocument();
    });
  }
};

// MOBILE_SPEC.md §6 touch interaction test #5: the checkbox hit area is at least 44px on a no-hover
// story. This project's headless test browser (Vitest + Playwright, no `hasTouch`/mobile context) can't
// make `@media (hover: none)` match (see `checkbox.css`'s comment), so this adds the `.is-touch` escape
// hatch checkbox.css also styles, and measures the resulting `::before` overlay instead of the checkbox
// box itself (`getBoundingClientRect` doesn't see pseudo-elements).
export const CheckboxHitArea: Story = {
  play: async ({ canvasElement }) => {
    const checkbox = canvasElement.querySelector('.js-checkbox') as HTMLElement;
    checkbox.classList.add('is-touch');

    const rect = checkbox.getBoundingClientRect();
    const before = getComputedStyle(checkbox, '::before');
    const top = parseFloat(before.top);
    const bottom = parseFloat(before.bottom);
    const left = parseFloat(before.left);
    const right = parseFloat(before.right);

    const width = rect.width + Math.abs(left) + Math.abs(right);
    const height = rect.height + Math.abs(top) + Math.abs(bottom);

    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
  }
};

// MOBILE_SPEC.md §6 touch interaction test #6: desktop mouse behavior is unchanged by the pointer-aware
// handlers — mouse down selects, double-click edits.
export const DesktopRegression: Story = {
  play: async ({ canvasElement }) => {
    const item = canvasElement.querySelector('.js-item') as HTMLElement;

    fireEvent.mouseDown(item);
    await waitFor(() => expect(item.className).toContain('is-selected'));

    fireEvent.doubleClick(item);
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-test-task-name-input]')).toBeInTheDocument()
    );
  }
};

// SYNC_DESIGN.md §14.1: a caution icon shows in the row when a quarantined outbox unit touches this task.
// Clicking it must not also select the row (`c-item` isn't `is-selected` afterwards).
export const WithSyncIssue: Story = {
  decorators: [withSyncIssue(sampleTask.id)],
  play: async ({ canvasElement }) => {
    const item = canvasElement.querySelector('.js-item') as HTMLElement;
    const indicator = canvasElement.querySelector('.c-sync-issue-indicator') as HTMLElement;
    expect(indicator).toBeInTheDocument();

    fireEvent.click(indicator);
    expect(item.className).not.toContain('is-selected');
  }
};

export const WithSyncIssueCompact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  decorators: [withSyncIssue(sampleTask.id)]
};
