import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { sampleData, AREA_PERSONAL_ID, AREA_WORK_ID, withAreas } from '../../fixtures/sampleData';
import type { ThingsData } from '../../models/types';
import { useThings } from '../../state/hooks';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { TagsField } from '../TagsField';
import { TagsFilter } from '../TagsFilter';

// AF5 (AREAS_AND_OKRS.md §3.5, §3.4): a tag's context menu, and the area glyph on the chips it belongs to.
// Right-click opens **Make Area** or **Stop Using as Area** on regular layouts; a touch long-press opens the
// same menu as a Sheet on compact. `area.focus` is pinned on, and the last stories check that with it off a
// right-click does nothing of ours and no chip shows a glyph. Work is an area, Personal/Errands/Urgent are not.

let latest: ThingsData | undefined;

function Probe({ children }: { children: ReactNode }) {
  latest = useThings().data;
  return <>{children}</>;
}

/** The tags filter over the store's tags, so a Make Area shows on the chip straight away. */
function FilterRow() {
  const { data } = useThings();
  return <TagsFilter tags={data.tags} />;
}

/** The tag field with the store's Work and Personal applied, as in an editor. */
function FieldRow() {
  const { data } = useThings();
  const itemTags = data.tags.filter(tag => [AREA_WORK_ID, AREA_PERSONAL_ID].includes(tag.id));
  return (
    <TagsField
      itemTags={itemTags}
      addTag={() => {}}
      removeTag={() => {}}
      createTag={() => data.tags[0]}
    />
  );
}

// `withAreas` makes Work and Personal areas; Personal is made plain again so each story has one of each.
const withAreasData = withAreas(sampleData);
const data: ThingsData = {
  ...withAreasData,
  tags: withAreasData.tags.map(tag =>
    tag.id === AREA_PERSONAL_ID ? { ...tag, isArea: false, areaOrder: null } : tag
  )
};

const meta: Meta<typeof FilterRow> = {
  title: 'Components/TagContextMenu',
  component: FilterRow,
  decorators: [
    Story => (
      <Probe>
        <Story />
      </Probe>
    )
  ],
  parameters: {
    things: { initialData: data } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  }
};

export default meta;

type Story = StoryObj<typeof FilterRow>;

const MOBILE = { viewport: { value: 'iphone16' } };

const body = (canvasElement: HTMLElement) => within(canvasElement.ownerDocument.body);

const chip = (canvasElement: HTMLElement, tagId: string) =>
  canvasElement.querySelector<HTMLElement>(`[data-test-tags-filter-item="${tagId}"]`)!;

const tagById = (id: string) => latest!.tags.find(tag => tag.id === id)!;

export const MakeAreaOnDesktop: Story = {
  play: async ({ canvasElement }) => {
    const personal = chip(canvasElement, AREA_PERSONAL_ID);
    expect(personal.querySelector('.c-area-glyph')).toBeNull();

    fireEvent.contextMenu(personal);
    const item = await body(canvasElement).findByRole('menuitem', { name: 'Make Area' });
    await userEvent.click(item);

    await waitFor(() => expect(tagById(AREA_PERSONAL_ID).isArea).toBe(true));
    // The chip now carries the glyph, and the right-click did not select the tag.
    await waitFor(() => expect(personal.querySelector('.c-area-glyph')).not.toBeNull());
    expect(personal).not.toHaveClass('is-selected');
  }
};

export const StopUsingAsAreaOnDesktop: Story = {
  play: async ({ canvasElement }) => {
    const work = chip(canvasElement, AREA_WORK_ID);
    expect(work.querySelector('.c-area-glyph')).not.toBeNull();

    fireEvent.contextMenu(work);
    await userEvent.click(
      await body(canvasElement).findByRole('menuitem', { name: 'Stop Using as Area' })
    );

    await waitFor(() =>
      expect(tagById(AREA_WORK_ID)).toMatchObject({ isArea: false, areaOrder: null })
    );
    await waitFor(() => expect(work.querySelector('.c-area-glyph')).toBeNull());
    // Demoting leaves the tag on its projects.
    expect(latest!.projects.filter(p => p.tagIds.includes(AREA_WORK_ID)).length).toBeGreaterThan(0);
  }
};

export const MakeAreaOnMobile: Story = {
  globals: MOBILE,
  play: async ({ canvasElement }) => {
    const personal = chip(canvasElement, AREA_PERSONAL_ID);
    const rect = personal.getBoundingClientRect();
    const touch = {
      pointerType: 'touch',
      isPrimary: true,
      clientX: rect.x + 5,
      clientY: rect.y + 5
    };

    // A long-press (not a tap) opens the sheet.
    fireEvent.pointerDown(personal, touch);
    const item = await body(canvasElement).findByRole('menuitem', { name: 'Make Area' });
    fireEvent.pointerUp(personal, touch);
    // ... and the click that follows it does not select the tag.
    fireEvent.click(personal);
    expect(personal).not.toHaveClass('is-selected');

    await userEvent.click(item);
    await waitFor(() => expect(tagById(AREA_PERSONAL_ID).isArea).toBe(true));
  }
};

export const StopUsingAsAreaOnMobile: Story = {
  globals: MOBILE,
  play: async ({ canvasElement }) => {
    const work = chip(canvasElement, AREA_WORK_ID);
    const rect = work.getBoundingClientRect();
    const touch = {
      pointerType: 'touch',
      isPrimary: true,
      clientX: rect.x + 5,
      clientY: rect.y + 5
    };

    fireEvent.pointerDown(work, touch);
    const item = await body(canvasElement).findByRole('menuitem', { name: 'Stop Using as Area' });
    fireEvent.pointerUp(work, touch);
    await userEvent.click(item);
    await waitFor(() => expect(tagById(AREA_WORK_ID).isArea).toBe(false));
  }
};

export const ShortTapStillSelects: Story = {
  globals: MOBILE,
  play: async ({ canvasElement }) => {
    const personal = chip(canvasElement, AREA_PERSONAL_ID);
    const touch = { pointerType: 'touch', isPrimary: true };
    fireEvent.pointerDown(personal, touch);
    fireEvent.pointerUp(personal, touch);
    fireEvent.click(personal);

    await waitFor(() => expect(personal).toHaveClass('is-selected'));
    expect(body(canvasElement).queryByRole('menuitem')).not.toBeInTheDocument();
  }
};

export const GlyphInTheTagsFilter: Story = {
  play: async ({ canvasElement }) => {
    // Only the area chip carries the glyph.
    expect(chip(canvasElement, AREA_WORK_ID).querySelector('.c-area-glyph')).not.toBeNull();
    for (const id of [AREA_PERSONAL_ID, 'tagerrands00000', 'tagurgent000000']) {
      expect(chip(canvasElement, id).querySelector('.c-area-glyph')).toBeNull();
    }
  }
};

export const GlyphInTheTagsFilterMobile: Story = { ...GlyphInTheTagsFilter, globals: MOBILE };

export const GlyphInTheTagField: Story = {
  render: () => <FieldRow />,
  play: async ({ canvasElement }) => {
    const work = canvasElement.querySelector(`[data-test-tags-field-tag="${AREA_WORK_ID}"]`)!;
    const personal = canvasElement.querySelector(
      `[data-test-tags-field-tag="${AREA_PERSONAL_ID}"]`
    )!;
    expect(work.querySelector('.c-area-glyph')).not.toBeNull();
    expect(personal.querySelector('.c-area-glyph')).toBeNull();
  }
};

export const GlyphInTheTagFieldMobile: Story = { ...GlyphInTheTagField, globals: MOBILE };

export const TagFieldMenuOnDesktop: Story = {
  render: () => <FieldRow />,
  play: async ({ canvasElement }) => {
    const personal = canvasElement.querySelector<HTMLElement>(
      `[data-test-tags-field-tag="${AREA_PERSONAL_ID}"]`
    )!;
    fireEvent.contextMenu(personal);
    await userEvent.click(await body(canvasElement).findByRole('menuitem', { name: 'Make Area' }));
    await waitFor(() => expect(tagById(AREA_PERSONAL_ID).isArea).toBe(true));
    await waitFor(() => expect(personal.querySelector('.c-area-glyph')).not.toBeNull());
  }
};

export const FlagOffNoMenuNoGlyph: Story = {
  parameters: { flags: { 'area.focus': false } },
  play: async ({ canvasElement }) => {
    const work = chip(canvasElement, AREA_WORK_ID);
    expect(work.querySelector('.c-area-glyph')).toBeNull();
    expect(canvasElement.querySelector('.c-tag-menu-anchor')).toBeNull();
    fireEvent.contextMenu(work);
    expect(body(canvasElement).queryByRole('menuitem')).not.toBeInTheDocument();
  }
};
