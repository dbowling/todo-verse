import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { sampleData, AREA_PERSONAL_ID, AREA_WORK_ID, withAreas } from '../../fixtures/sampleData';
import type { ThingsData } from '../../models/types';
import { useThings } from '../../state/hooks';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { waitForDropTarget } from '../../test/drag';
import { AreasSettingsLive } from './AreasSettingsLive';
import { SettingsContent } from './SettingsContent';

// AF5 (AREAS_AND_OKRS.md §3.5): Settings → Areas, the second Settings section. `AreasSettingsLive` runs on the
// real store, so a play function can check what a rename, a drag or a promote actually changed: `Probe` copies
// the store's data into `latest` on every render. `area.focus` is pinned on; the last stories check the section
// is absent with the flag off.

let latest: ThingsData | undefined;

function Probe({ children }: { children: ReactNode }) {
  latest = useThings().data;
  return <>{children}</>;
}

const areaData = withAreas(sampleData);

const MOBILE = { viewport: { value: 'iphone16' } };

const meta: Meta<typeof AreasSettingsLive> = {
  title: 'Settings/AreasSettings',
  component: AreasSettingsLive,
  decorators: [
    Story => (
      <Probe>
        <div className="c-settings__content">
          <Story />
        </div>
      </Probe>
    )
  ],
  parameters: {
    things: { initialData: areaData } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  }
};

export default meta;

type Story = StoryObj<typeof AreasSettingsLive>;

const body = (canvasElement: HTMLElement) => within(canvasElement.ownerDocument.body);

const rowNames = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLInputElement>('.c-areas-settings__name')).map(
    input => input.value
  );

const tagById = (id: string) => latest!.tags.find(tag => tag.id === id)!;

export const WithAreas: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Sidebar order (`areaOrder`): Work, then Personal.
    expect(rowNames(canvasElement)).toEqual(['Work', 'Personal']);
    expect(canvas.getAllByRole('button', { name: 'Stop Using as Area' })).toHaveLength(2);
    expect(canvas.getByRole('button', { name: 'New Area' })).toBeEnabled();
    expect(canvas.getByRole('button', { name: 'Add an existing tag' })).toBeEnabled();
    expect(canvas.queryByText(/Areas are tags that group/)).not.toBeInTheDocument();
  }
};

export const WithAreasMobile: Story = { ...WithAreas, globals: MOBILE };

export const Empty: Story = {
  parameters: { things: { initialData: sampleData } satisfies ThingsStoryParameters },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(
      canvas.getByText('Areas are tags that group your projects in the sidebar and power Focus.')
    ).toBeInTheDocument();
    expect(canvas.queryByRole('list', { name: 'Areas' })).not.toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'New Area' })).toBeEnabled();
    expect(canvas.getByRole('button', { name: 'Add an existing tag' })).toBeEnabled();
  }
};

export const EmptyMobile: Story = { ...Empty, globals: MOBILE };

export const Renaming: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByLabelText('Area name, Personal');
    await userEvent.clear(field);
    await userEvent.type(field, 'Home{Enter}');

    await waitFor(() => expect(tagById(AREA_PERSONAL_ID).name).toBe('Home'));
    expect(rowNames(canvasElement)).toEqual(['Work', 'Home']);
    // Only the tag's name changed.
    expect(tagById(AREA_PERSONAL_ID)).toMatchObject({ isArea: true, areaOrder: 'a1' });
  }
};

export const RenameToExistingNameIsRefused: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByLabelText('Area name, Personal');
    await userEvent.clear(field);
    // Case-insensitive, like `createTag`: "errands" is the plain tag "Errands".
    await userEvent.type(field, 'errands{Enter}');

    expect(await canvas.findByRole('alert')).toHaveTextContent('already exists');
    expect(tagById(AREA_PERSONAL_ID).name).toBe('Personal');
    await waitFor(() => expect(field).toHaveValue('Personal'));
  }
};

export const EscapeRevertsARename: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByLabelText('Area name, Work');
    await userEvent.type(field, ' stuff{Escape}');
    await waitFor(() => expect(field).toHaveValue('Work'));
    expect(tagById(AREA_WORK_ID).name).toBe('Work');
  }
};

export const ReorderingChangesOneRecord: Story = {
  play: async ({ canvasElement }) => {
    // Let the harness settle before the drag: dnd-kit cancels a drag on `resize`.
    await new Promise(resolve => setTimeout(resolve, 100));
    const before = latest!.tags;

    const rows = Array.from(canvasElement.querySelectorAll<HTMLElement>('.c-areas-settings__row'));
    const [first, second] = rows;
    const handle = first.querySelector<HTMLElement>('.js-handle')!;
    const firstRect = first.getBoundingClientRect();
    const secondRect = second.getBoundingClientRect();

    fireEvent.mouseDown(handle, { button: 0, clientX: firstRect.x + 5, clientY: firstRect.y + 5 });
    fireEvent.mouseMove(document, { clientX: firstRect.x + 5, clientY: firstRect.y + 10 });
    await waitFor(() => expect(first).toHaveClass('is-dragging'));
    fireEvent.mouseMove(document, {
      clientX: secondRect.x + 5,
      clientY: secondRect.y + secondRect.height - 2
    });
    await waitForDropTarget(second);
    fireEvent.mouseUp(document);

    await waitFor(() => expect(rowNames(canvasElement)).toEqual(['Personal', 'Work']));
    // One drag, one tag record: exactly one tag differs from before, and only in its `areaOrder`.
    const changed = latest!.tags.filter(tag => tag !== before.find(old => old.id === tag.id));
    expect(changed).toHaveLength(1);
    const old = before.find(tag => tag.id === changed[0].id)!;
    expect({ ...changed[0], areaOrder: old.areaOrder }).toEqual(old);
    expect(changed[0].areaOrder).not.toBe(old.areaOrder);
    // dnd-kit swallows clicks for a moment after a drag ends; let that pass so the next story's first click lands.
    await new Promise(resolve => setTimeout(resolve, 100));
  }
};

export const StopUsingAsArea: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = within(canvas.getByTestId(`area-row-${AREA_WORK_ID}`));
    await userEvent.click(row.getByRole('button', { name: 'Stop Using as Area' }));

    await waitFor(() => expect(rowNames(canvasElement)).toEqual(['Personal']));
    // Still a tag, with its items untouched.
    expect(tagById(AREA_WORK_ID)).toMatchObject({ name: 'Work', isArea: false, areaOrder: null });
    expect(latest!.projects).toEqual(areaData.projects);
    expect(latest!.tasks).toEqual(areaData.tasks);
  }
};

export const NewAreaPrompt: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'New Area' }));
    await userEvent.type(await canvas.findByLabelText('Area name'), 'Health{Enter}');

    await waitFor(() => expect(rowNames(canvasElement)).toEqual(['Work', 'Personal', 'Health']));
    expect(latest!.tags.find(tag => tag.name === 'Health')).toMatchObject({ isArea: true });
    // The prompt closed and the two actions are back.
    expect(canvas.getByRole('button', { name: 'New Area' })).toBeInTheDocument();
  }
};

export const NewAreaPromptMobile: Story = {
  globals: MOBILE,
  play: NewAreaPrompt.play
};

export const PromotePickerOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Add an existing tag' }));

    const menu = await body(canvasElement).findByRole('menu', { name: 'Tags' });
    // Only the plain tags are offered, by name.
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map(item => item.textContent)
    ).toEqual(['Errands', 'Urgent']);
  }
};

export const PromotePickerOpenMobile: Story = { ...PromotePickerOpen, globals: MOBILE };

export const PromoteFromPicker: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Add an existing tag' }));
    const menu = await body(canvasElement).findByRole('menu', { name: 'Tags' });
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Urgent' }));

    await waitFor(() => expect(rowNames(canvasElement)).toEqual(['Work', 'Personal', 'Urgent']));
    expect(latest!.tags.find(tag => tag.name === 'Urgent')).toMatchObject({ isArea: true });
  }
};

export const PromoteFromPickerMobile: Story = { ...PromoteFromPicker, globals: MOBILE };

export const NoOtherTags: Story = {
  parameters: {
    things: {
      initialData: {
        ...areaData,
        tags: areaData.tags.filter(tag => tag.isArea)
      }
    } satisfies ThingsStoryParameters
  },
  play: async ({ canvasElement }) => {
    expect(
      within(canvasElement).getByRole('button', { name: 'Add an existing tag' })
    ).toBeDisabled();
  }
};

// The section inside the real Settings content: second, after General (PREFERENCES PR6).
export const SectionOrder: Story = {
  render: () => <SettingsContent />,
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', { name: 'Settings sections' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map(button => button.textContent)
    ).toEqual(['General', 'Areas', 'Ways of working', 'Account']);

    await userEvent.click(within(nav).getByRole('button', { name: 'Areas' }));
    expect(await within(canvasElement).findByLabelText('Area name, Work')).toBeInTheDocument();
  }
};

export const SectionOrderMobile: Story = { ...SectionOrder, globals: MOBILE };

export const FlagOffHidesTheSection: Story = {
  render: () => <SettingsContent />,
  parameters: { flags: { 'area.focus': false } },
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', { name: 'Settings sections' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map(button => button.textContent)
    ).toEqual(['General', 'Ways of working', 'Account']);
  }
};
