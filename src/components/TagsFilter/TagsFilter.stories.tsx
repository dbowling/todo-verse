import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TagsFilter } from './TagsFilter';
import { useTagsFilter } from '../../state';
import { tags } from '../../fixtures/sampleData';

const meta: Meta<typeof TagsFilter> = {
  title: 'Components/TagsFilter',
  component: TagsFilter,
  tags: ['autodocs'],
  args: {
    tags
  }
};

export default meta;

type Story = StoryObj<typeof TagsFilter>;

export const Default: Story = {};

export const Empty: Story = {
  args: { tags: [] }
};

/** Pre-selects a single tag via the shared `useTagsFilter` store to show the selected state. */
function TagSelectedDecorator() {
  const tagsFilter = useTagsFilter();

  useEffect(() => {
    tagsFilter.select(tags[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <TagsFilter tags={tags} />;
}

export const TagSelected: Story = {
  render: () => <TagSelectedDecorator />
};

/** Pre-selects multiple tags (as happens with cmd/ctrl-click) via the shared store. */
function MultipleTagsSelectedDecorator() {
  const tagsFilter = useTagsFilter();

  useEffect(() => {
    tagsFilter.select([tags[0].id, tags[1].id]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <TagsFilter tags={tags} />;
}

export const MultipleTagsSelected: Story = {
  render: () => <MultipleTagsSelectedDecorator />
};

/** Pre-enables "No Tag" mode via the shared store. */
function NoTagModeDecorator() {
  const tagsFilter = useTagsFilter();

  useEffect(() => {
    tagsFilter.enableNoTagMode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <TagsFilter tags={tags} />;
}

export const NoTagMode: Story = {
  render: () => <NoTagModeDecorator />
};

// MOBILE_SPEC.md §4/§6: on compact, the tags filter is one horizontally scrollable row.
export const Compact: Story = {
  globals: { viewport: { value: 'iphone16' } }
};
