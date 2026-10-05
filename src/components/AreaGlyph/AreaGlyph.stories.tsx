import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { sampleData, withAreas } from '../../fixtures/sampleData';
import type { Task, Tag } from '../../models/types';
import type { ThingsStoryParameters } from '../../../.storybook/preview';
import { KanbanCard } from '../KanbanBoard/KanbanCard';
import { TaskInfo } from '../TaskInfo';
import { AreaGlyph } from './AreaGlyph';

// AF5 (AREAS_AND_OKRS.md §3.4): the quiet glyph an area tag shows before its name. Here on a to-do row's chip
// and a board card's chip (the tag field and the tags filter have their own stories under
// `Components/TagContextMenu`). Work is an area, Errands is a plain tag. With `area.focus` off there is no
// glyph. Matrix cards carry no tag chips today, so there is nothing to mark there.

const data = withAreas(sampleData);
const workTask = data.tasks.find(task => task.id === 'tskstandup00000') as Task;
const plainTask = data.tasks.find(task => task.id === 'tsktaxdocs00000') as Task;
const workTag = data.tags.find(tag => tag.name === 'Work') as Tag;
const plainTag = data.tags.find(tag => tag.name === 'Errands') as Tag;

const MOBILE = { viewport: { value: 'iphone16' } };

const meta: Meta<typeof AreaGlyph> = {
  title: 'Components/AreaGlyph',
  component: AreaGlyph,
  tags: ['autodocs'],
  args: { tag: workTag },
  parameters: {
    things: { initialData: data } satisfies ThingsStoryParameters,
    flags: { 'area.focus': true }
  }
};

export default meta;

type Story = StoryObj<typeof AreaGlyph>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.c-area-glyph')).not.toBeNull();
  }
};

export const PlainTagHasNoGlyph: Story = {
  args: { tag: plainTag },
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.c-area-glyph')).toBeNull();
  }
};

export const FlagOff: Story = {
  parameters: { flags: { 'area.focus': false } },
  play: async ({ canvasElement }) => {
    expect(canvasElement.querySelector('.c-area-glyph')).toBeNull();
  }
};

function chipOf(canvasElement: HTMLElement, name: string) {
  return within(canvasElement)
    .getAllByText(name)
    .map(node => node.closest('.c-item__tag'))
    .find(Boolean) as HTMLElement;
}

export const OnARowChip: Story = {
  render: () => (
    <div>
      <TaskInfo task={workTask} toggleCheckbox={fn()} />
      <TaskInfo task={plainTask} toggleCheckbox={fn()} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    expect(chipOf(canvasElement, 'Work').querySelector('.c-area-glyph')).not.toBeNull();
    expect(chipOf(canvasElement, 'Errands').querySelector('.c-area-glyph')).toBeNull();
  }
};

export const OnARowChipMobile: Story = { ...OnARowChip, globals: MOBILE };

export const OnABoardCardChip: Story = {
  render: () => (
    <div style={{ width: 280 }}>
      <KanbanCard item={workTask} data={data} now={new Date()} />
      <KanbanCard item={plainTask} data={data} now={new Date()} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    expect(chipOf(canvasElement, 'Work').querySelector('.c-area-glyph')).not.toBeNull();
    expect(chipOf(canvasElement, 'Errands').querySelector('.c-area-glyph')).toBeNull();
  }
};
