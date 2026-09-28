import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, waitFor } from 'storybook/test';
import { TagsFilterItem } from './TagsFilterItem';
import { useTagsFilter } from '../../state';
import { sampleData, sampleTag } from '../../fixtures/sampleData';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { AppDndProvider, type DropHandlers, type DropUi } from '../../dnd';
import { ItemsList } from '../ItemsList';
import { moveMouseOver, startMouseDrag, waitForDropHighlight } from '../../test/drag';
import { tap } from '../../test/touch';

const meta: Meta<typeof TagsFilterItem> = {
  title: 'Components/TagsFilterItem',
  component: TagsFilterItem,
  tags: ['autodocs'],
  args: {
    item: sampleTag,
    selectItem: fn(),
    toggleItem: fn()
  }
};

export default meta;

type Story = StoryObj<typeof TagsFilterItem>;

export const Default: Story = {};

/** Renders the item already selected by pre-selecting it in the shared `useTagsFilter` store. */
function SelectedDecorator() {
  const tagsFilter = useTagsFilter();

  useEffect(() => {
    tagsFilter.select(sampleTag.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <TagsFilterItem item={sampleTag} selectItem={fn()} toggleItem={fn()} />;
}

export const Selected: Story = {
  render: () => <SelectedDecorator />
};

// MOBILE_SPEC.md §4/§5.1: touch tap selects the tag, same as a plain mousedown.
export const TouchTap: Story = {
  play: async ({ canvasElement, args }) => {
    const item = canvasElement.querySelector('.c-tags-filter__item') as HTMLElement;
    tap(item);
    expect(args.selectItem).toHaveBeenCalledWith(sampleTag);
  }
};

// Desktop regression: a plain mousedown still selects the tag.
export const DesktopRegression: Story = {
  play: async ({ canvasElement, args }) => {
    const item = canvasElement.querySelector('.c-tags-filter__item') as HTMLElement;
    fireEvent.mouseDown(item);
    expect(args.selectItem).toHaveBeenCalledWith(sampleTag);
  }
};

// A tag chip is a `src/dnd/types.ts` drop target (`useDropTarget`) — a list row dropped on it adds
// the tag (Owner decisions: "Tag filter chips add the tag"). `tskweekendcamp0` has no tags in the fixture
// data, so dropping it here is a real `apply addTag`, not a no-op.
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

function DropAddsTagDemo() {
  const task = sampleData.tasks.find(t => t.id === 'tskweekendcamp0')!;
  return (
    <div>
      <div className="c-folder" data-testid="list">
        <ItemsList items={[task]} />
      </div>
      <div className="c-tags-filter">
        <TagsFilterItem item={sampleTag} />
      </div>
    </div>
  );
}

const dropAddsTagSpy = fn();

export const DropAddsTag: Story = {
  parameters: {
    things: { initialData: sampleData } satisfies ThingsStoryParameters
  },
  render: () => (
    <AppDndProvider handlers={noopHandlers({ addItemTag: dropAddsTagSpy })} ui={noopUi()}>
      <DropAddsTagDemo />
    </AppDndProvider>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-item-id="tskweekendcamp0"]')).toBeInTheDocument()
    );
    await new Promise(resolve => setTimeout(resolve, 100));

    const row = canvasElement
      .querySelector('[data-item-id="tskweekendcamp0"]')!
      .closest('.sortable-item') as HTMLElement;
    const chip = canvasElement.querySelector('.c-tags-filter__item') as HTMLElement;

    await startMouseDrag(row);
    moveMouseOver(chip);
    await waitForDropHighlight(chip);
    fireEvent.mouseUp(document);

    await waitFor(() =>
      expect(dropAddsTagSpy).toHaveBeenCalledWith('tskweekendcamp0', sampleTag.id)
    );
  }
};
