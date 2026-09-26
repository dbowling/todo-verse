import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import type { Project } from '../../models/types';
import {
  sampleCompletedProject,
  sampleData,
  sampleProject,
  projects
} from '../../fixtures/sampleData';
import { tap } from '../../test/touch';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { ProjectForm } from './ProjectForm';

const somedayProject: Project = projects.find(project => project.id === 'prjjapantrip000')!;

const deletedProject: Project = { ...sampleProject, id: 'project-story-deleted', isDeleted: true };

const emptyProject: Project = {
  ...sampleProject,
  id: 'project-story-empty',
  name: 'Home organization',
  notes: '',
  tagIds: [],
  deadline: null
};

const meta: Meta<typeof ProjectForm> = {
  title: 'Components/ProjectForm',
  component: ProjectForm,
  tags: ['autodocs'],
  args: {
    project: sampleProject,
    setProjectName: fn(),
    setProjectNotes: fn(),
    markProjectAsCompleted: fn(),
    markProjectAsNew: fn(),
    deleteProject: fn(),
    undeleteProject: fn(),
    setProjectWhen: fn(),
    setProjectDeadline: fn(),
    addItemTag: fn(),
    removeItemTag: fn()
  },
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof ProjectForm>;

/** `prjwebsite00000`: has a deadline, tags, and several active tasks (anytime, with a deadline). */
export const Default: Story = {};

/** `prjjapantrip000`: `when: 'someday'`, no deadline — the When row is shown, the deadline row isn't. */
export const Someday: Story = {
  args: {
    project: somedayProject
  }
};

/** `prjnewsletter00`: `status: 'completed'`, no tasks left. */
export const Completed: Story = {
  args: {
    project: sampleCompletedProject
  }
};

/** A project with no tasks at all — "Mark as completed" in the dropdown menu completes it directly,
 * without the "this project has N incomplete to-dos" popover. */
export const NoActiveTasks: Story = {
  args: {
    project: emptyProject
  }
};

/** `isDeleted: true` — the dropdown menu offers "Recover deleted project" instead of "Delete project". */
export const Deleted: Story = {
  args: {
    project: deletedProject
  }
};

// MOBILE_SPEC.md §5.7/§7 (batch d): the "More" menu (with its nested When/Deadline menus) moves to a
// `Sheet` on compact. Its nested menus replace the sheet content — with a "Back" button in the header —
// instead of stacking a second sheet.
export const MoreMenuCompact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);

    const trigger = canvasElement.querySelector<HTMLElement>('.c-item-form__dropdown-trigger');
    if (!trigger) {
      throw new Error('Could not find the "More" menu trigger');
    }
    tap(trigger);

    const dialog = await body.findByRole('dialog');
    // A bottom sheet: its bottom edge sits flush with the viewport's bottom edge. The sheet slides up
    // from `translateY(100%)` (Sheet.tsx's `sheetSlide` variant), so wait for that entrance to settle
    // before measuring, rather than assuming it's already applied.
    const view = canvasElement.ownerDocument.defaultView!;
    await waitFor(() =>
      expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0)
    );
    expect(await body.findByText('More')).toBeInTheDocument();

    const whenItem = await body.findByText('When');
    tap(whenItem);

    // Replaced in place — still a single sheet, not a second one stacked on top.
    expect(body.getAllByRole('dialog')).toHaveLength(1);
    expect(await body.findByText('Back')).toBeInTheDocument();
    expect(body.queryByText('More')).not.toBeInTheDocument();
    expect(await body.findByText('today')).toBeInTheDocument();

    const backButton = await body.findByText('Back');
    tap(backButton);

    expect(await body.findByText('More')).toBeInTheDocument();
    expect(body.queryByText('today')).not.toBeInTheDocument();
  }
};

// MOBILE_SPEC.md §5.3/§6: a "Done" footer button. A project's form is always inline (no `stopEditing`
// concept like a task's), so "Done" just blurs the focused field, which flushes its pending `onBlur`
// commit. Shown only on `(hover: none)` — see `TaskForm.stories.tsx`'s `Compact` story for why this
// asserts presence/wiring rather than CSS visibility.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } },
  play: async ({ canvasElement, args }) => {
    const doneButton = canvasElement.querySelector(
      '[data-test-project-form-done]'
    ) as HTMLButtonElement;
    expect(doneButton).toBeInTheDocument();

    const nameField = canvasElement.querySelector('.js-name-field') as HTMLInputElement;
    nameField.focus();

    doneButton.click();
    expect(args.setProjectName).toHaveBeenCalled();
    expect(document.activeElement).not.toBe(nameField);
  }
};
