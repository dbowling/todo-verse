import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import type { Tag } from '../../models/types';
import { tags as sampleTags } from '../../fixtures/sampleData';
import { useThings } from '../../state/hooks';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { TagsField } from './TagsField';
import { EMPTY_USER_SETTINGS } from '../../models/preferences';

const meta: Meta<typeof TagsField> = {
  title: 'Components/TagsField',
  component: TagsField,
  tags: ['autodocs'],
  args: {
    itemTags: sampleTags.slice(0, 2),
    addTag: fn(),
    removeTag: fn(),
    createTag: fn((name: string) => ({
      id: `tag-new-${name}`,
      name,
      isArea: false,
      areaOrder: null
    }))
  },
  parameters: {
    things: {
      initialData: { tasks: [], projects: [], tags: sampleTags, settings: EMPTY_USER_SETTINGS }
    } satisfies ThingsStoryParameters
  }
};

export default meta;

type Story = StoryObj<typeof TagsField>;

export const Default: Story = {};

export const NoTags: Story = {
  args: {
    itemTags: []
  }
};

export const AllTagsApplied: Story = {
  args: {
    itemTags: sampleTags
  }
};

export const Interactive: Story = {
  render: function InteractiveTagsField() {
    // Uses the real store (`useThings().actions.createTag`) so newly-created tags are immediately
    // available for autocomplete, exactly as they would be in the app.
    const { data, actions } = useThings();
    const [itemTags, setItemTags] = useState<Tag[]>(sampleTags.slice(0, 1));

    return (
      <TagsField
        itemTags={itemTags}
        addTag={tag => setItemTags(prev => (prev.includes(tag) ? prev : [...prev, tag]))}
        removeTag={tag => setItemTags(prev => prev.filter(existing => existing !== tag))}
        createTag={name => {
          const id = actions.createTag(name);
          return (
            data.tags.find(tag => tag.id === id) ?? { id, name, isArea: false, areaOrder: null }
          );
        }}
      />
    );
  },
  parameters: {
    things: {
      initialData: { tasks: [], projects: [], tags: sampleTags, settings: EMPTY_USER_SETTINGS }
    } satisfies ThingsStoryParameters
  }
};
