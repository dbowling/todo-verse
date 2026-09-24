import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { TagsFilterItem } from './TagsFilterItem';
import { useTagsFilter } from '../../state';
import { sampleTag } from '../../fixtures/sampleData';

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
