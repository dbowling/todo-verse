import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn } from 'storybook/test';
import { TagsFilterItem } from './TagsFilterItem';
import { useTagsFilter } from '../../state';
import { sampleTag } from '../../fixtures/sampleData';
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
