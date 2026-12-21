import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { AREA_PERSONAL_ID, AREA_WORK_ID, sampleData } from '../../fixtures/sampleData';
import { BOARD_UPDATE_ID, OFFSITE_ID, withAreaProjects } from '../../fixtures/areaViewData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { moveMouseToPoint, startMouseDrag, waitForDropTarget } from '../../test/drag';
import { tap } from '../../test/touch';
import { ThingsApp } from '../ThingsApp';

// AF4 (AREAS_AND_OKRS.md §3.2, §3.5, AO25): the sidebar's area groups, the New menu and New Area prompt, and
// the area view, through the real app shell and store. `area.focus` is pinned on; the data is
// `withAreaProjects` (Work: stand-up, "Plan the offsite", "Send the board update" (committed) as loose
// to-dos, and Website Redesign, Quarterly Planning (committed) as projects; Personal; Side Project with no
// area). `item.commitments` is off unless a story pins it.

const areaData = withAreaProjects(sampleData);

const meta: Meta<typeof ThingsApp> = {
  title: 'Components/AppContainer/Areas',
  component: ThingsApp,
  parameters: {
    layout: 'fullscreen',
    things: { initialData: areaData, initialView: 'today' } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  }
};

export default meta;

type Story = StoryObj<typeof ThingsApp>;

const inArea = (areaId: string): ThingsStoryParameters => ({
  initialData: areaData,
  initialView: { area: areaId }
});

const compact = { globals: { viewport: { value: 'iphone16' } } };

const body = (canvasElement: HTMLElement) => within(canvasElement.ownerDocument.body);

const STANDUP = 'Daily stand-up meeting';
const OFFSITE = 'Plan the offsite';
const BOARD = 'Send the board update';

/** `names` sorted by where each one is in the page (so a story can assert the order things are shown in). */
function displayOrder(root: HTMLElement, names: string[]): string[] {
  const elements = new Map(names.map(name => [name, within(root).getByText(name)]));
  return [...names].sort((a, b) =>
    elements.get(a)!.compareDocumentPosition(elements.get(b)!) & Node.DOCUMENT_POSITION_FOLLOWING
      ? -1
      : 1
  );
}

const sidebarRows = (group: HTMLElement) =>
  Array.from(group.querySelectorAll('.c-sidebar-nav__item-wrap')).map(el => el.textContent?.trim());

const groupOf = (root: HTMLElement, areaId: string) =>
  root.querySelector<HTMLElement>(`[data-testid="area-group-${areaId}"]`)!;

// Drags `dragged` until its own center sits on `target`'s center (see `SidebarNav.Areas.stories.tsx`).
async function dragRowOnto(dragged: Element, target: Element) {
  const from = dragged.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  await startMouseDrag(dragged);
  moveMouseToPoint(from.x + 10, from.y + 10 + (to.y + to.height / 2 - (from.y + from.height / 2)));
  await waitForDropTarget(target);
}

const waitPastClickSuppression = () => new Promise(resolve => setTimeout(resolve, 100));

// --- Sidebar -----------------------------------------------------------------------------------------

export const SidebarDragChangesOnlyThatGroup: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(sidebarRows(groupOf(canvasElement, AREA_WORK_ID))).toEqual([
        'Website Redesign',
        'Quarterly Planning'
      ])
    );
    await new Promise(resolve => setTimeout(resolve, 100));
    const work = groupOf(canvasElement, AREA_WORK_ID);
    const [website, quarterly] = Array.from(
      work.querySelectorAll<HTMLElement>('.c-sidebar-nav__item-wrap')
    );

    await dragRowOnto(quarterly, website);
    fireEvent.mouseUp(document);

    // Work's group reordered through the store; Personal still has its own order for the same project.
    await waitFor(() =>
      expect(sidebarRows(groupOf(canvasElement, AREA_WORK_ID))).toEqual([
        'Quarterly Planning',
        'Website Redesign'
      ])
    );
    expect(sidebarRows(groupOf(canvasElement, AREA_PERSONAL_ID))).toEqual([
      'Plan Japan Trip',
      'Quarterly Planning'
    ]);
  }
};

// --- New menu and New Area ---------------------------------------------------------------------------

export const NewMenuOffersProjectAndArea: Story = {
  play: async ({ canvasElement }) => {
    const body_ = body(canvasElement);
    (await body_.findByTestId('new-list-menu')).click();

    const menu = await body_.findByRole('menu', { name: 'New' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map(item => item.textContent)
    ).toEqual(['New Project', 'New Area']);
  }
};

export const NewProjectFromTheMenu: Story = {
  play: async ({ canvasElement }) => {
    const body_ = body(canvasElement);
    const countBefore = () => canvasElement.querySelectorAll('.c-sidebar-nav__item-wrap').length;
    await waitFor(() => expect(countBefore()).toBe(5));

    (await body_.findByTestId('new-list-menu')).click();
    (await body_.findByRole('menuitem', { name: 'New Project' })).click();

    await waitFor(() => expect(countBefore()).toBe(6));
    await waitFor(() => expect(body_.queryByRole('menu')).not.toBeInTheDocument());
  }
};

export const NewAreaAsksForAName: Story = {
  play: async ({ canvasElement }) => {
    const body_ = body(canvasElement);
    (await body_.findByTestId('new-list-menu')).click();
    (await body_.findByRole('menuitem', { name: 'New Area' })).click();

    const input = await body_.findByRole('textbox', { name: 'Area name' });
    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.type(input, 'Health{Enter}');

    // A third group, last in the sidebar, and the dialog is gone.
    await waitFor(() =>
      expect(
        Array.from(canvasElement.querySelectorAll('.c-sidebar-nav__group-heading')).map(el =>
          el.textContent?.replace('▾', '').trim()
        )
      ).toEqual(['Work', 'Personal', 'Health'])
    );
    await waitFor(() =>
      expect(body_.queryByRole('textbox', { name: 'Area name' })).not.toBeInTheDocument()
    );
  }
};

export const NewAreaCreateButton: Story = {
  play: async ({ canvasElement }) => {
    const body_ = body(canvasElement);
    (await body_.findByTestId('new-list-menu')).click();
    (await body_.findByRole('menuitem', { name: 'New Area' })).click();

    await userEvent.type(await body_.findByRole('textbox', { name: 'Area name' }), 'Health');
    (await body_.findByRole('button', { name: 'Create' })).click();

    expect(await within(canvasElement).findByText('Health')).toBeInTheDocument();
  }
};

export const NewAreaEscapeCancels: Story = {
  play: async ({ canvasElement }) => {
    const body_ = body(canvasElement);
    (await body_.findByTestId('new-list-menu')).click();
    (await body_.findByRole('menuitem', { name: 'New Area' })).click();

    const input = await body_.findByRole('textbox', { name: 'Area name' });
    await userEvent.type(input, 'Health{Escape}');

    await waitFor(() =>
      expect(body_.queryByRole('textbox', { name: 'Area name' })).not.toBeInTheDocument()
    );
    expect(canvasElement.querySelectorAll('.c-sidebar-nav__group-heading')).toHaveLength(2);
  }
};

export const NewAreaEmptyNameCancels: Story = {
  play: async ({ canvasElement }) => {
    const body_ = body(canvasElement);
    (await body_.findByTestId('new-list-menu')).click();
    (await body_.findByRole('menuitem', { name: 'New Area' })).click();

    const input = await body_.findByRole('textbox', { name: 'Area name' });
    await userEvent.type(input, '   {Enter}');

    await waitFor(() =>
      expect(body_.queryByRole('textbox', { name: 'Area name' })).not.toBeInTheDocument()
    );
    expect(canvasElement.querySelectorAll('.c-sidebar-nav__group-heading')).toHaveLength(2);
  }
};

export const NewMenuCompact: Story = {
  ...compact,
  play: async ({ canvasElement }) => {
    const body_ = body(canvasElement);
    tap(await within(canvasElement).findByRole('button', { name: 'Menu' }));

    // The same menu inside the drawer, as a Sheet on compact.
    tap(await body_.findByTestId('new-list-menu'));
    const menu = await body_.findByRole('menu', { name: 'New' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map(item => item.textContent)
    ).toEqual(['New Project', 'New Area']);

    tap(within(menu).getByRole('menuitem', { name: 'New Area' }));
    expect(await body_.findByRole('textbox', { name: 'Area name' })).toBeInTheDocument();
  }
};

// Flag off: the footer action is exactly today's single "New Project" button.
export const FlagOffKeepsNewProject: Story = {
  parameters: { flags: { 'area.focus': false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText('New Project')).toBeInTheDocument();
    expect(canvas.queryByTestId('new-list-menu')).not.toBeInTheDocument();
    expect(canvasElement.querySelectorAll('.c-sidebar-nav__group-heading')).toHaveLength(0);
  }
};

// --- Area view ---------------------------------------------------------------------------------------

export const AreaViewFromTheSidebar: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByText('Work', { selector: '.c-sidebar-nav__text' });
    heading.click();

    // The header is the area's own name and the content is the area's.
    await waitFor(() =>
      expect(canvasElement.querySelector('.c-folder__title-text')).toHaveTextContent('Work')
    );
    expect(await canvas.findByText(STANDUP)).toBeInTheDocument();
    expect(
      canvas.getByText('Website Redesign', { selector: '.c-folder__group-text' })
    ).toBeInTheDocument();
  }
};

export const AreaView: Story = {
  parameters: { things: inArea(AREA_WORK_ID) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText(STANDUP)).toBeInTheDocument();
    expect(canvasElement.querySelector('.c-folder__title-text')).toHaveTextContent('Work');

    // Loose to-dos in `order`, then the projects in `areaOrder`, each with its to-dos.
    expect(displayOrder(canvasElement, [STANDUP, OFFSITE, BOARD])).toEqual([
      STANDUP,
      OFFSITE,
      BOARD
    ]);
    const groups = Array.from(canvasElement.querySelectorAll('[data-testid="area-project-group"]'));
    expect(groups.map(group => group.querySelector('.c-folder__group-text')?.textContent)).toEqual([
      'Website Redesign',
      'Quarterly Planning'
    ]);
    expect(
      within(groups[0] as HTMLElement).getByText('Draft homepage wireframes')
    ).toBeInTheDocument();
    expect(within(groups[1] as HTMLElement).getByText('Review last quarter')).toBeInTheDocument();
    // Another area's loose to-do is not here, and nothing is committed with the flag off.
    expect(canvas.queryByText('Dentist appointment')).not.toBeInTheDocument();
    expect(canvasElement.querySelector('[data-testid="committed-badge"]')).toBeNull();
  }
};

// AO25: with `item.commitments` on, committed first in each group, each group otherwise in its normal order.
export const AreaViewCommittedFirst: Story = {
  parameters: {
    things: inArea(AREA_WORK_ID),
    flags: { 'area.focus': true, 'item.commitments': true }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText(STANDUP)).toBeInTheDocument();

    expect(displayOrder(canvasElement, [STANDUP, OFFSITE, BOARD])).toEqual([
      BOARD,
      STANDUP,
      OFFSITE
    ]);
    const groups = Array.from(canvasElement.querySelectorAll('[data-testid="area-project-group"]'));
    expect(groups.map(group => group.querySelector('.c-folder__group-text')?.textContent)).toEqual([
      'Quarterly Planning',
      'Website Redesign'
    ]);
    // Inside the committed project its committed to-do is first too.
    expect(
      displayOrder(groups[0] as HTMLElement, ['Review last quarter', 'Draft the budget'])
    ).toEqual(['Draft the budget', 'Review last quarter']);
  }
};

// AO25: a drag stays inside its group -- a loose to-do dropped across the committed boundary is refused, and
// inside the uncommitted group it reorders (one key, only the dragged to-do).
export const AreaViewDragsStayInTheirGroup: Story = {
  parameters: {
    things: inArea(AREA_WORK_ID),
    flags: { 'area.focus': true, 'item.commitments': true }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText(STANDUP);
    await new Promise(resolve => setTimeout(resolve, 100));
    const rowOf = (id: string) =>
      canvasElement.querySelector(`[data-item-id="${id}"]`)!.closest('.sortable-item')!;

    // Across the boundary: the stand-up dropped on the committed board update. Refused.
    await dragRowOnto(rowOf('tskstandup00000'), rowOf(BOARD_UPDATE_ID));
    fireEvent.mouseUp(document);
    await waitFor(() => expect(rowOf('tskstandup00000')).not.toHaveClass('is-dragging'));
    expect(displayOrder(canvasElement, [STANDUP, OFFSITE, BOARD])).toEqual([
      BOARD,
      STANDUP,
      OFFSITE
    ]);

    // Inside the uncommitted group: "Plan the offsite" above the stand-up.
    await waitPastClickSuppression();
    await dragRowOnto(rowOf(OFFSITE_ID), rowOf('tskstandup00000'));
    fireEvent.mouseUp(document);
    await waitFor(() =>
      expect(displayOrder(canvasElement, [STANDUP, OFFSITE, BOARD])).toEqual([
        BOARD,
        OFFSITE,
        STANDUP
      ])
    );
  }
};

// AE3: Focus never scopes an area view. Focused on Personal, the Work area view still shows Work.
export const AreaViewIgnoresFocus: Story = {
  args: { initialFocus: AREA_PERSONAL_ID },
  parameters: { things: inArea(AREA_WORK_ID) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText(STANDUP)).toBeInTheDocument();
    expect(
      canvas.getByText('Website Redesign', { selector: '.c-folder__group-text' })
    ).toBeInTheDocument();
    expect(canvasElement.querySelector('.c-folder__title-text')).toHaveTextContent('Work');
  }
};

export const AreaViewEmpty: Story = {
  parameters: {
    things: {
      initialData: {
        ...areaData,
        tags: [
          ...areaData.tags,
          { id: 'taghealth000000', name: 'Health', isArea: true, areaOrder: 'a2' }
        ]
      },
      initialView: { area: 'taghealth000000' }
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('.c-folder__title-text')).toHaveTextContent('Health')
    );
    expect(await within(canvasElement).findByText('Create a new to-do')).toBeInTheDocument();
  }
};

export const AreaViewCompact: Story = {
  ...compact,
  parameters: {
    things: inArea(AREA_WORK_ID),
    flags: { 'area.focus': true, 'item.commitments': true }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText(STANDUP)).toBeInTheDocument();
    // The area's name is the compact header's title, and the content is the same as on desktop.
    expect(canvasElement.querySelector('.c-app-header__title')).toHaveTextContent('Work');
    expect(displayOrder(canvasElement, [STANDUP, OFFSITE, BOARD])).toEqual([
      BOARD,
      STANDUP,
      OFFSITE
    ]);
    expect(
      canvas.getByText('Quarterly Planning', { selector: '.c-folder__group-text' })
    ).toBeInTheDocument();
  }
};

// Flag off, or a tag that is not an area: the area view falls back to Today.
export const AreaViewFlagOffFallsBackToToday: Story = {
  parameters: { things: inArea(AREA_WORK_ID), flags: { 'area.focus': false } },
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('.c-folder__title-text')).toHaveTextContent('today')
    );
    expect(canvasElement.querySelectorAll('[data-testid="area-project-group"]')).toHaveLength(0);
  }
};

export const AreaViewOfANonAreaTagFallsBackToToday: Story = {
  parameters: { things: inArea('tagurgent000000') },
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('.c-folder__title-text')).toHaveTextContent('today')
    );
  }
};

// Creating a to-do in an area view must not crash (capture semantics are AF6's).
export const AreaViewNewTodoDoesNotCrash: Story = {
  parameters: { things: inArea(AREA_WORK_ID) },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByText(STANDUP);
    fireEvent.keyDown(document.body, { code: 'KeyN', key: 'n' });
    fireEvent.keyUp(document.body, { code: 'KeyN', key: 'n' });
    await waitFor(() =>
      expect(canvasElement.querySelector('.c-folder__title-text')).not.toBeNull()
    );
  }
};
