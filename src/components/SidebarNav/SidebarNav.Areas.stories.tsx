import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test';
import { SidebarNav, type SidebarNavProps } from './SidebarNav';
import { Drawer } from '../Drawer';
import { sampleData, AREA_PERSONAL_ID, AREA_WORK_ID } from '../../fixtures/sampleData';
import {
  JAPAN_PROJECT_ID,
  SIDE_PROJECT_ID,
  WEBSITE_PROJECT_ID,
  withAreaProjects
} from '../../fixtures/areaViewData';
import { MULTI_AREA_PROJECT_ID } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import {
  areaGroupsKey,
  createMemoryDeviceState,
  DeviceStateProvider,
  FocusProvider,
  type DeviceState
} from '../../focus';
import { moveMouseToPoint, startMouseDrag, waitForDropTarget } from '../../test/drag';

// AF4 (AREAS_AND_OKRS.md §3.2): the sidebar's area groups. `area.focus` is pinned on and the data is
// `withAreaProjects` (Work: Website Redesign + Quarterly Planning, Personal: Plan Japan Trip + Quarterly
// Planning, and Side Project with no area). The per-device store (collapse state) is an in-memory one per
// story. Flag-off and no-area stories at the end check the sidebar is exactly what it was.

const areaData = withAreaProjects(sampleData);

/** The store the current story's harness handed to `DeviceStateProvider`, for assertions in `play`. */
let currentStore: DeviceState | undefined;

interface HarnessProps {
  stored?: string[];
  focus?: string;
  children: ReactNode;
}

function Harness({ stored, focus, children }: HarnessProps) {
  const [store] = useState(() =>
    createMemoryDeviceState(stored ? { [areaGroupsKey('local')]: stored } : {})
  );
  currentStore = store;
  return (
    <DeviceStateProvider value={{ state: store, userId: 'local' }}>
      <FocusProvider initialFocus={focus}>
        <div className="l-container__sidebar">{children}</div>
      </FocusProvider>
    </DeviceStateProvider>
  );
}

interface AreaSidebarParameters {
  stored?: string[];
  focus?: string;
}

const meta: Meta<typeof SidebarNav> = {
  title: 'Components/SidebarNav/Areas',
  component: SidebarNav,
  args: {
    reorderItems: fn(),
    reorderAreaProjects: fn()
  },
  decorators: [
    (Story, context) => {
      const { stored, focus } = (context.parameters.areaSidebar ?? {}) as AreaSidebarParameters;
      return (
        <Harness stored={stored} focus={focus}>
          <Story />
        </Harness>
      );
    }
  ],
  parameters: {
    things: { initialData: areaData, initialView: 'today' } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  }
};

export default meta;

type Story = StoryObj<typeof SidebarNav>;

const headings = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('.c-sidebar-nav__group-heading')).map(el =>
    el.textContent?.replace('▾', '').trim()
  );

const wraps = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>('.c-sidebar-nav__item-wrap'));

const names = (root: HTMLElement) => wraps(root).map(el => el.textContent?.trim());

const inDrawer = { globals: { viewport: { value: 'iphone16' } } };

const group = (root: HTMLElement, areaId: string) =>
  root.querySelector<HTMLElement>(`[data-testid="area-group-${areaId}"]`)!;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(headings(canvasElement)).toEqual(['Work', 'Personal']));
    // Each group's projects nested in `areaOrder` order, then the no-area list at the bottom.
    expect(wraps(group(canvasElement, AREA_WORK_ID)).map(el => el.textContent?.trim())).toEqual([
      'Website Redesign',
      'Quarterly Planning'
    ]);
    expect(wraps(group(canvasElement, AREA_PERSONAL_ID)).map(el => el.textContent?.trim())).toEqual(
      ['Plan Japan Trip', 'Quarterly Planning']
    );
    expect(names(canvasElement).slice(-1)).toEqual(['Side Project']);
  }
};

export const MultiAreaProjectUnderBothGroups: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(headings(canvasElement)).toHaveLength(2));
    expect(
      within(group(canvasElement, AREA_WORK_ID)).getByText('Quarterly Planning')
    ).toBeInTheDocument();
    expect(
      within(group(canvasElement, AREA_PERSONAL_ID)).getByText('Quarterly Planning')
    ).toBeInTheDocument();
    expect(within(canvasElement).getAllByText('Quarterly Planning')).toHaveLength(2);
  }
};

export const GroupsCompact: Story = {
  ...inDrawer,
  decorators: [
    Story => (
      <Drawer open onClose={fn()}>
        <Story />
      </Drawer>
    )
  ],
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    expect(await body.findByText('Work')).toBeInTheDocument();
    expect(body.getByText('Personal')).toBeInTheDocument();
    expect(body.getAllByText('Quarterly Planning')).toHaveLength(2);
    expect(body.getByText('Side Project')).toBeInTheDocument();
    // The disclosure is a real touch target on compact (MOBILE_SPEC §5).
    const toggle = body.getByTestId(`area-group-toggle-${AREA_WORK_ID}`);
    expect(toggle.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  }
};

export const CollapsedGroup: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = await canvas.findByTestId(`area-group-toggle-${AREA_WORK_ID}`);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    toggle.click();

    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'false'));
    expect(canvas.queryByText('Website Redesign')).not.toBeInTheDocument();
    // The other group is unaffected and the Work heading stays.
    expect(canvas.getAllByText('Quarterly Planning')).toHaveLength(1);
    expect(canvas.getByText('Work')).toBeInTheDocument();
    await waitFor(async () =>
      expect(await currentStore!.get(areaGroupsKey('local'))).toEqual([AREA_WORK_ID])
    );

    toggle.click();
    await waitFor(() => expect(canvas.getByText('Website Redesign')).toBeInTheDocument());
    await waitFor(async () => expect(await currentStore!.get(areaGroupsKey('local'))).toEqual([]));
  }
};

export const StoredCollapseIsRestored: Story = {
  parameters: { areaSidebar: { stored: [AREA_PERSONAL_ID] } satisfies AreaSidebarParameters },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId(`area-group-toggle-${AREA_PERSONAL_ID}`)).toHaveAttribute(
        'aria-expanded',
        'false'
      )
    );
    expect(canvas.queryByText('Plan Japan Trip')).not.toBeInTheDocument();
    expect(canvas.getByText('Website Redesign')).toBeInTheDocument();
  }
};

function RemountDemo({ args }: { args: SidebarNavProps }) {
  const [mounts, setMounts] = useState(0);
  return (
    <>
      <button type="button" data-testid="remount" onClick={() => setMounts(count => count + 1)}>
        Remount
      </button>
      <SidebarNav key={mounts} {...args} />
    </>
  );
}

export const CollapseSurvivesRemount: Story = {
  render: args => <RemountDemo args={args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = await canvas.findByTestId(`area-group-toggle-${AREA_WORK_ID}`);
    toggle.click();
    await waitFor(() => expect(canvas.queryByText('Website Redesign')).not.toBeInTheDocument());
    await waitFor(async () =>
      expect(await currentStore!.get(areaGroupsKey('local'))).toEqual([AREA_WORK_ID])
    );

    canvas.getByTestId('remount').click();

    // A fresh sidebar over the same store comes back collapsed.
    await waitFor(() =>
      expect(canvas.getByTestId(`area-group-toggle-${AREA_WORK_ID}`)).toHaveAttribute(
        'aria-expanded',
        'false'
      )
    );
    expect(canvas.queryByText('Website Redesign')).not.toBeInTheDocument();
    expect(canvas.getByText('Plan Japan Trip')).toBeInTheDocument();
  }
};

export const FocusedOnOneArea: Story = {
  parameters: { areaSidebar: { focus: AREA_PERSONAL_ID } satisfies AreaSidebarParameters },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(headings(canvasElement)).toEqual(['Personal']));
    // Only that group, and no bottom list.
    expect(names(canvasElement)).toEqual(['Plan Japan Trip', 'Quarterly Planning']);
    expect(within(canvasElement).queryByText('Side Project')).not.toBeInTheDocument();
  }
};

export const AreaViewSelected: Story = {
  parameters: {
    things: {
      initialData: areaData,
      initialView: { area: AREA_WORK_ID }
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    const heading = (await within(canvasElement).findByText('Work')).closest(
      '.c-sidebar-nav__group-heading'
    );
    expect(heading).toHaveClass('is-active');
  }
};

export const ChoosingTheNameOpensTheAreaView: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const name = await canvas.findByText('Personal');
    const heading = name.closest('.c-sidebar-nav__group-heading')!;
    expect(heading).not.toHaveClass('is-active');

    name.click();

    await waitFor(() => expect(heading).toHaveClass('is-active'));
    // Choosing the name never collapses the group.
    expect(canvas.getByText('Plan Japan Trip')).toBeInTheDocument();
  }
};

// Drags `dragged` until its own center sits on `target`'s center (`closestCenter` compares the dragged row's
// center, not the pointer), so the target is unambiguously the row it hovers whatever the gaps between rows.
async function dragRowOnto(dragged: HTMLElement, target: HTMLElement) {
  const from = dragged.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  await startMouseDrag(dragged);
  moveMouseToPoint(from.x + 10, from.y + 10 + (to.y + to.height / 2 - (from.y + from.height / 2)));
  await waitForDropTarget(target);
}

const dragSetup = async (canvasElement: HTMLElement) => {
  await waitFor(() => expect(wraps(canvasElement)).toHaveLength(5));
  // Let the harness's own layout settle (a late `resize` cancels a dnd-kit drag).
  await new Promise(resolve => setTimeout(resolve, 100));
  return wraps(canvasElement);
};

export const DragInsideAGroup: Story = {
  play: async ({ canvasElement, args }) => {
    // [Website, Quarterly] (Work), [Japan, Quarterly] (Personal), [Side Project]
    const rows = await dragSetup(canvasElement);

    await dragRowOnto(rows[1], rows[0]);
    fireEvent.mouseUp(document);

    // One group, plain project ids, and the plain list's reorder is untouched.
    await waitFor(() =>
      expect(args.reorderAreaProjects).toHaveBeenCalledWith(AREA_WORK_ID, [
        MULTI_AREA_PROJECT_ID,
        WEBSITE_PROJECT_ID
      ])
    );
    expect(args.reorderAreaProjects).toHaveBeenCalledTimes(1);
    expect(args.reorderItems).not.toHaveBeenCalled();
  }
};

export const DragInTheSecondCopyOfAMultiAreaProject: Story = {
  play: async ({ canvasElement, args }) => {
    const rows = await dragSetup(canvasElement);

    // Personal's copy of Quarterly Planning moves above Plan Japan Trip: Personal's group, not Work's.
    await dragRowOnto(rows[3], rows[2]);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(args.reorderAreaProjects).toHaveBeenCalledWith(AREA_PERSONAL_ID, [
        MULTI_AREA_PROJECT_ID,
        JAPAN_PROJECT_ID
      ])
    );
    expect(args.reorderAreaProjects).toHaveBeenCalledTimes(1);
  }
};

export const DragInPlainListUsesReorderItems: Story = {
  parameters: {
    things: {
      initialData: {
        ...areaData,
        projects: [
          ...areaData.projects,
          {
            ...areaData.projects.find(p => p.id === SIDE_PROJECT_ID)!,
            id: 'prjsideproject1',
            name: 'Garden',
            order: 'a6'
          }
        ]
      },
      initialView: 'today'
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement, args }) => {
    await waitFor(() => expect(wraps(canvasElement)).toHaveLength(6));
    await new Promise(resolve => setTimeout(resolve, 100));
    const rows = wraps(canvasElement);

    await dragRowOnto(rows[5], rows[4]);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(args.reorderItems).toHaveBeenCalledWith(['prjsideproject1', SIDE_PROJECT_ID])
    );
    expect(args.reorderAreaProjects).not.toHaveBeenCalled();
  }
};

const ORDER_BEFORE_DRAG = [
  'Website Redesign',
  'Quarterly Planning',
  'Plan Japan Trip',
  'Quarterly Planning',
  'Side Project'
];

async function expectRefusedDrag(
  canvasElement: HTMLElement,
  targetIndex: number,
  args: SidebarNavProps
) {
  const rows = await dragSetup(canvasElement);
  await dragRowOnto(rows[0], rows[targetIndex]);
  fireEvent.mouseUp(document);
  await waitFor(() => expect(rows[0]).not.toHaveClass('is-dragging'));

  // Nothing written, and the row snapped back: the order on screen is the order it was.
  expect(args.reorderAreaProjects).not.toHaveBeenCalled();
  expect(args.reorderItems).not.toHaveBeenCalled();
  expect(names(canvasElement)).toEqual(ORDER_BEFORE_DRAG);
}

// A project dragged from one area group into another is refused, like E5's group-restricted reorder.
export const CrossGroupDragIsRefused: Story = {
  play: ({ canvasElement, args }) => expectRefusedDrag(canvasElement, 2, args)
};

// ... and so is a drag from a group into the no-area list.
export const DragIntoThePlainListIsRefused: Story = {
  play: ({ canvasElement, args }) => expectRefusedDrag(canvasElement, 4, args)
};

// Flag off: today's sidebar, however many areas the data has -- one flat list, no group headings.
export const FlagOffIsTheFlatList: Story = {
  parameters: { flags: { 'area.focus': false } },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(wraps(canvasElement)).toHaveLength(4));
    expect(headings(canvasElement)).toEqual([]);
    expect(names(canvasElement)).toEqual([
      'Website Redesign',
      'Plan Japan Trip',
      'Quarterly Planning',
      'Side Project'
    ]);
  }
};

// Flag on but no areas: also today's sidebar.
export const NoAreasIsTheFlatList: Story = {
  parameters: {
    things: { initialData: sampleData, initialView: 'today' } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(wraps(canvasElement)).toHaveLength(1));
    expect(headings(canvasElement)).toEqual([]);
    expect(names(canvasElement)).toEqual(['Website Redesign']);
  }
};
