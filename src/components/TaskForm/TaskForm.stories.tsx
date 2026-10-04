import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactElement, ReactNode } from 'react';
import { useEffect } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Task } from '../../models/types';
import {
  sampleCompletedTask,
  sampleData,
  sampleOverdueTask,
  sampleTask,
  sampleTaskWithSubtasks,
  tasks
} from '../../fixtures/sampleData';
import { useTaskEditor } from '../../state';
import { tap } from '../../test/touch';
import { RemindersTestProvider } from '../../reminders/test/RemindersTestProvider';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { TaskForm } from './TaskForm';

// `TaskForm` edits the shared `useTaskEditor()` draft rather than receiving a `task` prop, so every
// story needs the draft loaded before it renders. This wrapper calls `edit(task)` on mount (and waits
// for the draft to show up) — see `CONVERSION_SPEC.md`'s note on TaskForm stories.
function LoadDraft({ task, children }: { task: Task; children: ReactNode }) {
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

function withTaskDraft(task: Task) {
  return function Decorator(Story: () => ReactElement) {
    return (
      <LoadDraft task={task}>
        <Story />
      </LoadDraft>
    );
  };
}

const taskInProject: Task = tasks.find(task => task.id === 'tskwireframes00')!;

const taskWithEverything: Task = {
  ...sampleOverdueTask,
  notes: 'Call the accountant first, then upload the scanned receipts.',
  subtasks: [
    { id: 'story-sub-1', name: 'Scan receipts', isCompleted: true },
    { id: 'story-sub-2', name: 'Fill out the form', isCompleted: false }
  ]
};

// R7: a stable list and one spy for the Reminders stories, so the context isn't rebuilt on each render.
const LINKED_TASK_IDS = [sampleTask.id];
const openReminder = fn();

function withLinkedToReminders(Story: () => ReactElement) {
  return (
    <RemindersTestProvider linkedTaskIds={LINKED_TASK_IDS} onOpenReminder={openReminder}>
      <Story />
    </RemindersTestProvider>
  );
}

const meta: Meta<typeof TaskForm> = {
  title: 'Components/TaskForm',
  component: TaskForm,
  tags: ['autodocs'],
  args: {
    placeholder: 'New To-Do',
    stopEditing: fn()
  },
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof TaskForm>;

export const Default: Story = {
  decorators: [withTaskDraft(sampleTaskWithSubtasks)]
};

export const WithNotesSubtasksTagsAndDeadline: Story = {
  decorators: [withTaskDraft(taskWithEverything)]
};

export const Inbox: Story = {
  decorators: [withTaskDraft(sampleTask)]
};

export const InProject: Story = {
  decorators: [withTaskDraft(taskInProject)]
};

export const Completed: Story = {
  decorators: [withTaskDraft(sampleCompletedTask)]
};

// MOBILE_SPEC.md §5.7/§7 (batch d) + §6 test #4: the When/Deadline/Move menus move to
// `ResponsivePopover` — an anchored popover on regular layouts (unchanged), a `Sheet` on compact.
export const WhenMenuRegular: Story = {
  decorators: [withTaskDraft(sampleTask)],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    const trigger = await canvas.findByText('Set when');
    tap(trigger);

    // Regular layout: an anchored floating-ui popover, not a `Sheet`.
    expect(await body.findByText('today')).toBeInTheDocument();
    expect(body.queryByRole('dialog')).not.toBeInTheDocument();
  }
};

export const WhenMenuCompact: Story = {
  decorators: [withTaskDraft(sampleTask)],
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    const trigger = await canvas.findByText('Set when');
    tap(trigger);

    const dialog = await body.findByRole('dialog');

    // A bottom sheet: its bottom edge sits flush with the viewport's bottom edge. Read the viewport
    // height off the story's own window (`canvasElement.ownerDocument.defaultView`), not the test
    // runner's outer window, since the story renders inside its own iframe. The sheet slides up from
    // `translateY(100%)` (Sheet.tsx's `sheetSlide` variant), so wait for that entrance to settle before
    // measuring, rather than assuming it's already applied.
    const view = canvasElement.ownerDocument.defaultView!;
    await waitFor(() =>
      expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0)
    );

    // Picking an option inside the sheet must actually apply it — guards against the sheet being
    // dismissed by the outside-press handler before the click lands (MOBILE_SPEC.md §6 test #4).
    const somedayOption = await body.findByText('someday');
    tap(somedayOption);

    // The sheet's exit is now an `AnimatePresence`-driven `m.div` (M3): it unmounts a frame after
    // `close()` runs rather than synchronously, so wait for it instead of asserting immediately.
    await waitFor(() => expect(body.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await canvas.findByText('someday')).toBeInTheDocument();
  }
};

// MOBILE_SPEC.md §5.3/§6: a "Done" footer button, calling the same `stopEditing` path as clicking
// outside or pressing Enter. It's shown only on `(hover: none)` — this project's headless test browser
// can't emulate that media feature (see `item-form.css`'s comment on `.c-item-form__footer`), so this
// asserts the button is present and wired, not its CSS visibility.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  decorators: [withTaskDraft(sampleTask)],
  play: async ({ canvasElement, args }) => {
    // The Done button only renders once the compact layout is detected, which can land a render later.
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-test-task-form-done]')).toBeInTheDocument()
    );
    const doneButton = canvasElement.querySelector(
      '[data-test-task-form-done]'
    ) as HTMLButtonElement;

    doneButton.click();
    await waitFor(() => expect(args.stopEditing).toHaveBeenCalled());
  }
};

// REMINDERS_SYNC.md §9.2 (R7): the editor of a linked to-do (flag on) shows the badge with its action spelled out.
export const LinkedToReminders: Story = {
  decorators: [withTaskDraft(sampleTask), withLinkedToReminders],
  parameters: { flags: { 'integration.appleReminders': true } },
  beforeEach: () => openReminder.mockClear(),
  play: async ({ canvasElement, args }) => {
    const badge = await within(canvasElement).findByRole('button', { name: 'Open in Reminders' });
    expect(badge).toHaveTextContent('Open in Reminders');

    await userEvent.click(badge);
    expect(openReminder).toHaveBeenCalledTimes(1);
    expect(openReminder).toHaveBeenCalledWith(sampleTask.id);
    // Using the badge doesn't leave the editor.
    expect(args.stopEditing).not.toHaveBeenCalled();
  }
};

export const LinkedToRemindersCompact: Story = {
  ...LinkedToReminders,
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const badge = await within(canvasElement).findByRole('button', { name: 'Open in Reminders' });
    // The headless browser can't match `(hover: none)`: measure the `.is-touch` overlay, as the row's story does.
    badge.classList.add('is-touch');
    const before = getComputedStyle(badge, '::before');
    expect(parseFloat(before.height)).toBeGreaterThanOrEqual(44);
    expect(parseFloat(before.width)).toBeGreaterThanOrEqual(44);
    badge.classList.remove('is-touch');

    tap(badge);
    expect(openReminder).toHaveBeenCalledWith(sampleTask.id);
  }
};

// Flag off: a linked to-do's editor shows nothing extra.
export const FlagOff: Story = {
  decorators: [withTaskDraft(sampleTask), withLinkedToReminders],
  parameters: { flags: { 'integration.appleReminders': false } },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByDisplayValue(sampleTask.name);
    expect(canvasElement.querySelector('.c-reminders-badge')).not.toBeInTheDocument();
  }
};
