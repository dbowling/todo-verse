import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { sampleData } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { dragOnto, moveMouseOver, startMouseDrag, waitForDropTarget } from '../../test/drag';
import { AppContainer } from './AppContainer';
import { ViewOutlet } from '../Views';

// Integration stories exercising the sidebar/tag-filter drop targets end to end — a real
// `ThingsProvider` store (via `parameters.things`, `sampleData`), `AppContainer`'s own wiring of
// `AppDndProvider`'s `handlers`/`ui` onto its `do*` actions and dialogs, and the real `Toast`/
// `ConfirmPrompt`/`WhenOptions` UI those drops trigger. See `SidebarNav.stories.tsx` and
// `ItemsList.stories.tsx` for the lower-level, spy-based versions of the same drops; these assert
// on the resulting store/DOM state instead, the way a person using the app would observe it.
//
// Only `prjwebsite00000` ("Website Redesign") is `isActive` in `sampleData` (the other two projects are
// `someday`/`completed`), so it's the one project that shows up as a sidebar drop target without
// building custom fixtures.

const meta: Meta<typeof AppContainer> = {
  title: 'Components/AppContainer/DragDrop',
  component: AppContainer,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    things: { initialData: sampleData, initialView: 'inbox' } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppContainer>
      <ViewOutlet />
    </AppContainer>
  )
};

export default meta;

type Story = StoryObj<typeof AppContainer>;

function findRow(canvasElement: HTMLElement, itemId: string): HTMLElement {
  return canvasElement.querySelector(`[data-item-id="${itemId}"]`)!.closest('.sortable-item')!;
}

function findNavLink(canvasElement: HTMLElement, text: string): HTMLElement {
  return Array.from(canvasElement.querySelectorAll<HTMLElement>('.c-sidebar-nav__item')).find(
    link => link.textContent?.includes(text)
  )!;
}

function findSidebarProject(canvasElement: HTMLElement, text: string): HTMLElement {
  return Array.from(canvasElement.querySelectorAll<HTMLElement>('.c-sidebar-nav__item-wrap')).find(
    wrap => wrap.textContent?.includes(text)
  )!;
}

/** Selects the item `itemId` for a multi-select drag without collapsing the selection
 * (cmd/ctrl-mousedown, mirroring `ItemsTask`/`ItemsProject`'s `metaKey` handling — `startMouseDrag`
 * deliberately doesn't do this, since most drags start from a single unselected row). Fired on the
 * `.js-item` element itself (`ItemsTask`/`ItemsProject`'s own root, where `selectTask`/`selectItem`'s
 * `onMouseDown` lives), not the `.sortable-item` wrapper `findRow` returns (that's where dnd-kit's own
 * drag-start listeners live instead — a mousedown fired on it never bubbles down to the inner element). */
function metaSelect(canvasElement: HTMLElement, itemId: string) {
  const itemEl = canvasElement.querySelector(`[data-item-id="${itemId}"]`)!;
  const rect = itemEl.getBoundingClientRect();
  fireEvent.mouseDown(itemEl, {
    button: 0,
    metaKey: true,
    clientX: rect.x + 10,
    clientY: rect.y + 5
  });
}

/** dnd-kit's `MouseSensor` installs a capturing, document-level `click` blocker for ~50ms after a drag
 * ends (`ItemsList.stories.tsx`'s `CompletableItemsDemo` comment has the source pointer), to stop the
 * drag's own `mouseup` from also being read as a click on whatever it landed on. A drop that opens a
 * dialog and is immediately followed by clicking a button in it (confirm/cancel, a calendar day) can
 * lose that click to the same blocker — so every such story waits this out first. */
async function waitPastClickSuppression() {
  await new Promise(resolve => setTimeout(resolve, 100));
}

export const TaskToSidebarProject: Story = {
  play: async ({ canvasElement }) => {
    const taskRow = findRow(canvasElement, 'tskreplysarah00');
    const projectWrap = findSidebarProject(canvasElement, 'Website Redesign');

    await startMouseDrag(taskRow);
    await dragOnto(projectWrap);

    // The task moved into the project and out of the Inbox (no longer `isInbox`), so it's gone from the
    // Inbox list it was dragged out of.
    await waitFor(() =>
      expect(
        canvasElement.querySelector('[data-item-id="tskreplysarah00"]')
      ).not.toBeInTheDocument()
    );
  }
};

export const NoOpDropOnOwnProject: Story = {
  parameters: {
    things: {
      initialData: sampleData,
      initialView: { project: 'prjwebsite00000' }
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    // `tskwireframes00` already belongs to `prjwebsite00000`, isn't in the inbox and isn't deleted —
    // dropping it back on its own sidebar project is a no-op (`resolveDrop`'s `alreadyInProject` path).
    const taskRow = findRow(canvasElement, 'tskwireframes00');
    const projectWrap = findSidebarProject(canvasElement, 'Website Redesign');

    await startMouseDrag(taskRow);
    await dragOnto(projectWrap);

    // Nothing changed: the row is still there, and no toast/dialog appeared.
    await waitFor(() => expect(taskRow).not.toHaveClass('is-dragging'));
    expect(canvasElement.querySelector('[data-item-id="tskwireframes00"]')).toBeInTheDocument();
    expect(canvasElement.ownerDocument.querySelector('.c-toast')).not.toBeInTheDocument();
    expect(canvasElement.ownerDocument.querySelector('.c-dialog')).not.toBeInTheDocument();
  }
};

export const ProjectRowToSidebarProjectWarns: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'logbook' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    // `prjnewsletter00` ("Newsletter Relaunch") is completed, so it shows up as a project row in the
    // Logbook. Dropping a *list* project row onto a sidebar project (as opposed to reordering within the
    // sidebar) is always rejected.
    const projectRow = findRow(canvasElement, 'prjnewsletter00');
    const projectWrap = findSidebarProject(canvasElement, 'Website Redesign');

    await startMouseDrag(projectRow);
    await dragOnto(projectWrap);

    const toast = await within(canvasElement.ownerDocument.body).findByText(
      "A project can't be moved into a project"
    );
    expect(toast).toBeInTheDocument();
  }
};

export const SelectionToToday: Story = {
  play: async ({ canvasElement }) => {
    const first = findRow(canvasElement, 'tskreplysarah00');
    const second = findRow(canvasElement, 'tskbirthday0000');

    metaSelect(canvasElement, 'tskreplysarah00');
    metaSelect(canvasElement, 'tskbirthday0000');
    await waitFor(() => expect(first).toHaveClass('is-selected'));
    await waitFor(() => expect(second).toHaveClass('is-selected'));

    const todayLink = findNavLink(canvasElement, 'Today');

    // `first` is already part of the (multi-item) selection, so the drag applies to the whole
    // selection, not just `first` — the "already-selected row" mousedown defers `selectOnly` rather than
    // collapsing it.
    await startMouseDrag(first);
    await dragOnto(todayLink);

    // Both moved to Today (`when: 'today'`, `isInbox: false`), so both are gone from the Inbox.
    await waitFor(() => {
      expect(
        canvasElement.querySelector('[data-item-id="tskreplysarah00"]')
      ).not.toBeInTheDocument();
      expect(
        canvasElement.querySelector('[data-item-id="tskbirthday0000"]')
      ).not.toBeInTheDocument();
    });
  }
};

export const MixedSelectionToInboxRejected: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'logbook' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    // A task and a project selected together, dragged onto Inbox: rejected outright (a project can't be
    // moved to the Inbox), and nothing is moved — not even the task.
    const taskRow = findRow(canvasElement, 'tskcompleted000');
    const projectRow = findRow(canvasElement, 'prjnewsletter00');

    metaSelect(canvasElement, 'tskcompleted000');
    metaSelect(canvasElement, 'prjnewsletter00');
    await waitFor(() => expect(taskRow).toHaveClass('is-selected'));
    await waitFor(() => expect(projectRow).toHaveClass('is-selected'));

    const inboxLink = findNavLink(canvasElement, 'Inbox');

    await startMouseDrag(taskRow);
    await dragOnto(inboxLink);

    const toast = await within(canvasElement.ownerDocument.body).findByText(
      "Projects can't be moved to the Inbox. Nothing was moved."
    );
    expect(toast).toBeInTheDocument();

    // Still logged, still selected — the reject never ran any handler.
    expect(canvasElement.querySelector('[data-item-id="tskcompleted000"]')).toBeInTheDocument();
    expect(canvasElement.querySelector('[data-item-id="prjnewsletter00"]')).toBeInTheDocument();
  }
};

export const TrashConfirm: Story = {
  play: async ({ canvasElement }) => {
    const taskRow = findRow(canvasElement, 'tskbirthday0000');
    const trashLink = findNavLink(canvasElement, 'Trash');

    await startMouseDrag(taskRow);
    await dragOnto(trashLink);

    const body = within(canvasElement.ownerDocument.body);
    await body.findByText("Move 'Buy Mom's birthday gift' to Trash?");

    const confirmButton = canvasElement.ownerDocument.querySelector(
      '.c-confirm__button--danger'
    ) as HTMLElement;
    expect(confirmButton).toHaveTextContent('Move to Trash');
    await waitPastClickSuppression();
    fireEvent.click(confirmButton);

    // Deleted -> no longer shown in the Inbox, and the dialog closes.
    await waitFor(() =>
      expect(
        canvasElement.querySelector('[data-item-id="tskbirthday0000"]')
      ).not.toBeInTheDocument()
    );
    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('.c-dialog')).not.toBeInTheDocument()
    );
  }
};

export const TrashCancel: Story = {
  play: async ({ canvasElement }) => {
    const taskRow = findRow(canvasElement, 'tskbirthday0000');
    const trashLink = findNavLink(canvasElement, 'Trash');

    await startMouseDrag(taskRow);
    await dragOnto(trashLink);

    const body = within(canvasElement.ownerDocument.body);
    await body.findByText("Move 'Buy Mom's birthday gift' to Trash?");

    // The confirm prompt's own Cancel button (not the dialog header's icon close button).
    const cancelButton = canvasElement.ownerDocument.querySelector(
      '.c-confirm__button:not(.c-confirm__button--danger)'
    ) as HTMLElement;
    expect(cancelButton).toHaveTextContent('Cancel');
    await waitPastClickSuppression();
    fireEvent.click(cancelButton);

    // Nothing changed: still in the Inbox, dialog closed.
    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('.c-dialog')).not.toBeInTheDocument()
    );
    expect(canvasElement.querySelector('[data-item-id="tskbirthday0000"]')).toBeInTheDocument();
  }
};

export const LogbookConfirmMultiple: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    const first = findRow(canvasElement, 'tskstandup00000');
    const second = findRow(canvasElement, 'tsktaxdocs00000');

    metaSelect(canvasElement, 'tskstandup00000');
    metaSelect(canvasElement, 'tsktaxdocs00000');
    await waitFor(() => expect(first).toHaveClass('is-selected'));
    await waitFor(() => expect(second).toHaveClass('is-selected'));

    const logbookLink = findNavLink(canvasElement, 'Logbook');

    await startMouseDrag(first);
    await dragOnto(logbookLink);

    const body = within(canvasElement.ownerDocument.body);
    await body.findByText('Complete 2 items?');

    // Exactly one "Cancel" button in the dialog: the `ConfirmPrompt`'s own — the dialog header's close
    // button is now an icon (no visible "Cancel" text), fixing the old bug of showing two Cancels.
    expect(
      body.getAllByText('Cancel').filter(element => element.tagName === 'BUTTON')
    ).toHaveLength(1);

    const confirmButton = body.getByText('Complete');
    await waitPastClickSuppression();
    fireEvent.click(confirmButton);

    // Both completed -> gone from Today (which only shows `status: 'new'` items).
    await waitFor(() => {
      expect(
        canvasElement.querySelector('[data-item-id="tskstandup00000"]')
      ).not.toBeInTheDocument();
      expect(
        canvasElement.querySelector('[data-item-id="tsktaxdocs00000"]')
      ).not.toBeInTheDocument();
    });
  }
};

export const UpcomingPicksDate: Story = {
  play: async ({ canvasElement }) => {
    const taskRow = findRow(canvasElement, 'tskreplysarah00');
    const upcomingLink = findNavLink(canvasElement, 'Upcoming');

    await startMouseDrag(taskRow);
    await dragOnto(upcomingLink);

    const body = within(canvasElement.ownerDocument.body);
    // `WhenOptions`' calendar, opened as the "Upcoming" dialog (`ui.pickDate` -> `openWhenDialogFor`).
    await body.findByText('Upcoming', { selector: '.c-dialog__title' });
    const todayCell = canvasElement.ownerDocument.querySelector(
      '.ember-power-calendar-day--today'
    ) as HTMLElement;
    await waitPastClickSuppression();
    fireEvent.click(todayCell);

    // `setWhen('upcoming', date)` ran, clearing `isInbox` -> gone from the Inbox, dialog closed.
    await waitFor(() =>
      expect(
        canvasElement.querySelector('[data-item-id="tskreplysarah00"]')
      ).not.toBeInTheDocument()
    );
    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('.c-dialog')).not.toBeInTheDocument()
    );
  }
};

export const UpcomingCancelLeavesItem: Story = {
  play: async ({ canvasElement }) => {
    const taskRow = findRow(canvasElement, 'tskreplysarah00');
    const upcomingLink = findNavLink(canvasElement, 'Upcoming');

    await startMouseDrag(taskRow);
    await dragOnto(upcomingLink);

    const body = within(canvasElement.ownerDocument.body);
    await body.findByText('Upcoming', { selector: '.c-dialog__title' });

    // The dialog header's close button: an icon button now, found by its accessible name.
    const cancelButton = body.getByRole('button', { name: 'Close' });
    await waitPastClickSuppression();
    fireEvent.click(cancelButton);

    // Cancelling the date picker changes nothing.
    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('.c-dialog')).not.toBeInTheDocument()
    );
    expect(canvasElement.querySelector('[data-item-id="tskreplysarah00"]')).toBeInTheDocument();
  }
};

export const DropOnTagFilter: Story = {
  play: async ({ canvasElement }) => {
    // `tskbirthday0000` ("Buy Mom's birthday gift") only has the Personal tag; dropping it on the Work
    // chip adds Work too.
    const taskRow = findRow(canvasElement, 'tskbirthday0000');
    const workChip = canvasElement.querySelector(
      '[data-test-tags-filter-item="tagwork00000000"]'
    ) as HTMLElement;

    await startMouseDrag(taskRow);
    await dragOnto(workChip);

    // Selecting the Work filter now shows both Work-tagged inbox tasks, including the one just tagged.
    fireEvent.mouseDown(workChip, { button: 0 });
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-item-id="tskbirthday0000"]')).toBeInTheDocument()
    );
    expect(canvasElement.querySelector('[data-item-id="tskreplysarah00"]')).toBeInTheDocument();
  }
};

export const SidebarProjectToTrash: Story = {
  play: async ({ canvasElement }) => {
    const projectWrap = findSidebarProject(canvasElement, 'Website Redesign');
    const trashLink = findNavLink(canvasElement, 'Trash');

    await startMouseDrag(projectWrap);
    await dragOnto(trashLink);

    const body = within(canvasElement.ownerDocument.body);
    await body.findByText("Move 'Website Redesign' to Trash?");
    const confirmButton = canvasElement.ownerDocument.querySelector(
      '.c-confirm__button--danger'
    ) as HTMLElement;
    await waitPastClickSuppression();
    fireEvent.click(confirmButton);

    // Deleted projects aren't `isActive`, so the sidebar no longer shows it.
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('.c-sidebar-nav__item-wrap')).toHaveLength(0)
    );
  }
};

const twoActiveProjects = sampleData.projects.map(project =>
  project.id === 'prjjapantrip000'
    ? { ...project, status: 'new' as const, when: 'anytime' as const }
    : project
);
const twoActiveProjectsData = { ...sampleData, projects: twoActiveProjects };

export const SidebarReorderStillWorks: Story = {
  parameters: {
    things: {
      initialData: twoActiveProjectsData,
      initialView: 'inbox'
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    const getWraps = () =>
      Array.from(canvasElement.querySelectorAll<HTMLElement>('.c-sidebar-nav__item-wrap'));

    await waitFor(() => expect(getWraps()).toHaveLength(2));
    // Let the layout settle before starting the drag (dnd-kit cancels an in-progress drag on `resize`).
    await new Promise(resolve => setTimeout(resolve, 100));

    const [first, second] = getWraps();
    expect(first).toHaveTextContent('Website Redesign');
    expect(second).toHaveTextContent('Plan Japan Trip');

    await startMouseDrag(first);
    moveMouseOver(second);
    await waitForDropTarget(second);
    fireEvent.mouseUp(document);

    // The two sidebar rows swapped order — `AppDndProvider`'s app-level drop logic never runs for a
    // sidebar-to-sidebar drag (it's a plain reorder), it's handled entirely by `SidebarNav`'s own
    // `useDndMonitor`, the same as `SidebarNav.stories.tsx`'s `SidebarReorderUnderAppProvider`.
    await waitFor(() => {
      const [newFirst, newSecond] = getWraps();
      expect(newFirst).toHaveTextContent('Plan Japan Trip');
      expect(newSecond).toHaveTextContent('Website Redesign');
    });
  }
};

export const TrashRowToTodayRestores: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'trash' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    // `tsktrashed00000` is deleted (`when: 'anytime'`) — trash rows are draggable, and dropping one on
    // any other target restores it first, then applies the target's effect (here, `setWhen('today')`).
    const trashedRow = findRow(canvasElement, 'tsktrashed00000');
    const todayLink = findNavLink(canvasElement, 'Today');

    await startMouseDrag(trashedRow);
    await dragOnto(todayLink);

    // Restored and moved to Today -> no longer deleted, so it's gone from the Trash list.
    await waitFor(() =>
      expect(
        canvasElement.querySelector('[data-item-id="tsktrashed00000"]')
      ).not.toBeInTheDocument()
    );
  }
};
